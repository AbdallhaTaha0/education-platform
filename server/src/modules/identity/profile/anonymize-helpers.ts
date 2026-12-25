import type { IdentityContext } from '../service.js';
import { getLogger } from '../../../logger.js';
import { isValidEssayStorageKey } from '../../assessments/essay-image.js';
import { ApiError } from '../errors.js';
import { PASSWORD_MAX_LENGTH, rejectPrivilegeFields } from '../validation.js';
import { UUID_PATTERN } from './shared.js';

export function anonymizedPhoneForStudent(studentId: string): string {
  const hex = studentId.replace(/-/g, '').slice(0, 12);
  const digits = (BigInt(`0x${hex}`) % 10_000_000_000n).toString().padStart(10, '0');
  return `+20000${digits}`;
}

export function extractEssayImageKeys(answers: unknown, studentId: string): string[] {
  if (!Array.isArray(answers)) return [];
  const prefix = `essay-answers/${studentId}/`;
  const keys: string[] = [];
  for (const item of answers) {
    if (!item || typeof item !== 'object') continue;
    const image = (item as { image?: unknown }).image;
    if (!image || typeof image !== 'object') continue;
    const key = (image as { storageKey?: unknown }).storageKey;
    if (typeof key === 'string' && key.startsWith(prefix) && isValidEssayStorageKey(key)) {
      keys.push(key);
    }
  }
  return keys;
}

export function parseAnonymizeRequest(
  studentId: string,
  rawBody: unknown,
): { adminPassword: string; reason: string } {
  rejectPrivilegeFields(rawBody);
  if (!UUID_PATTERN.test(studentId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid anonymization request.');
  }
  const body = rawBody as Record<string, unknown>;
  if (Object.keys(body).some((k) => !['adminPassword', 'reason'].includes(k))) {
    throw new ApiError(400, 'INVALID_FIELD', 'Only adminPassword and reason are permitted.');
  }
  const adminPassword = body['adminPassword'];
  if (
    typeof adminPassword !== 'string' ||
    adminPassword.length === 0 ||
    adminPassword.length > PASSWORD_MAX_LENGTH
  ) {
    throw new ApiError(403, 'INVALID_ADMIN_PASSWORD', 'Admin password is incorrect.');
  }
  const rawReason = body['reason'];
  if (typeof rawReason !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Reason is required (3 to 300 characters).', {
      field: 'reason',
    });
  }
  const reason = rawReason.trim();
  if (reason.length < 3 || reason.length > 300) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Reason must be between 3 and 300 characters.', {
      field: 'reason',
    });
  }
  return { adminPassword, reason };
}

export async function collectAndMarkStudentR2Keys(
  tx: Parameters<Parameters<IdentityContext['prisma']['$transaction']>[0]>[0],
  studentId: string,
): Promise<{
  proofRows: Array<{ requestId: string; storageKey: string | null }>;
  proofStorageKeys: string[];
  essayStorageKeys: string[];
}> {
  const proofRows = tx.rechargeProof?.findMany
    ? await tx.rechargeProof.findMany({
        where: {
          request: { studentId },
          OR: [{ bytes: { not: null } }, { storageKey: { not: null } }],
        },
        select: { requestId: true, storageKey: true },
      })
    : [];
  const proofStorageKeys = proofRows
    .map((p) => p.storageKey)
    .filter((k): k is string => typeof k === 'string' && k.length > 0);

  const essayKeySet = new Set<string>();
  if (tx.assessmentSubmission?.findMany) {
    const submissions = await tx.assessmentSubmission.findMany({
      where: { studentId },
      select: { answers: true },
    });
    for (const sub of submissions) {
      for (const key of extractEssayImageKeys(sub.answers, studentId)) {
        essayKeySet.add(key);
      }
    }
  }
  if (tx.materialObject?.findMany) {
    const mats = await tx.materialObject.findMany({
      where: { storageKey: { startsWith: `essay-answers/${studentId}/` } },
      select: { storageKey: true },
    });
    for (const m of mats) {
      essayKeySet.add(m.storageKey);
    }
  }
  const essayStorageKeys = [...essayKeySet];
  const allKeysToMark = [...new Set([...proofStorageKeys, ...essayStorageKeys])];
  if (allKeysToMark.length > 0 && tx.materialObject) {
    for (const storageKey of allKeysToMark) {
      if (typeof tx.materialObject.upsert === 'function') {
        await tx.materialObject.upsert({
          where: { storageKey },
          create: { storageKey, state: 'DELETE' },
          update: { state: 'DELETE' },
        });
      } else if (typeof tx.materialObject.updateMany === 'function') {
        await tx.materialObject.updateMany({
          where: { storageKey },
          data: { state: 'DELETE' },
        });
      }
    }
  }
  return { proofRows, proofStorageKeys, essayStorageKeys };
}

export async function deleteAnonymizedR2Objects(
  ctx: IdentityContext,
  studentId: string,
  keys: readonly string[],
): Promise<void> {
  const allObjectKeys = [...new Set(keys)];
  if (allObjectKeys.length === 0 || !ctx.storage) return;
  for (const storageKey of allObjectKeys) {
    try {
      await ctx.storage.deleteObject(storageKey);
      if (ctx.prisma.materialObject?.deleteMany) {
        await ctx.prisma.materialObject
          .deleteMany({ where: { storageKey } })
          .catch(() => undefined);
      }
    } catch (err) {
      getLogger().warn({ err, studentId }, 'anonymize_storage_delete_failed');
    }
  }
}
