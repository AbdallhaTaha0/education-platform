import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { IdentityContext } from '../service.js';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { ensureRedis } from '../../../infra/redis.js';
import { ApiError } from '../errors.js';
import { ADMIN_PASSWORD_RESET_LIMIT, checkRateLimit, rateLimited } from '../rateLimit.js';
import { hashPassword, verifyPassword } from '../password.js';
import {
  anonymizedPhoneForStudent,
  collectAndMarkStudentR2Keys,
  deleteAnonymizedR2Objects,
  parseAnonymizeRequest,
} from './anonymize-helpers.js';
import { publishRevokedSessions } from './shared.js';

export interface AnonymizeStudentResult {
  studentId: string;
  anonymizedAt: string;
  revokedSessions: number;
  revokedSubscriptions: number;
  deletedProofCount: number;
  deletedEssayImageCount: number;
}

/**
 * Audited, step-up verified student account anonymization (privacy deletion).
 * Scrubs all student PII across User/StudentProfile/RechargeRequest/RechargeProof,
 * revokes active sessions, subscriptions, and playback, deletes private R2 objects
 * best-effort, and preserves append-only financial/ledger records.
 */
export async function anonymizeStudent(
  ctx: IdentityContext,
  adminUserId: string,
  studentId: string,
  rawBody: unknown,
): Promise<AnonymizeStudentResult> {
  const { adminPassword, reason } = parseAnonymizeRequest(studentId, rawBody);

  if (ctx.redis && typeof ctx.redis.checkRateLimit === 'function') {
    await ensureRedis(ctx.redis);
    const rl = await checkRateLimit(
      ctx.redis,
      'admin-student-anonymize:actor',
      adminUserId,
      ADMIN_PASSWORD_RESET_LIMIT,
    );
    if (!rl.allowed) {
      throw rateLimited(rl.retryAfterSec);
    }
  }

  // Step-up authentication: verify the acting admin's password.
  const admin = await ctx.prisma.user.findUnique({
    where: { id: adminUserId },
    select: { id: true, role: true, passwordHash: true },
  });
  if (!admin || admin.role !== 'ADMIN') {
    throw new ApiError(403, 'FORBIDDEN', 'Admin access is required.');
  }
  const verified = await verifyPassword(
    admin.passwordHash,
    adminPassword,
    ctx.auth.argon2.pepper,
  );
  if (!verified) {
    throw new ApiError(403, 'INVALID_ADMIN_PASSWORD', 'Admin password is incorrect.');
  }

  // Pre-validate target before hashing an unusable replacement password.
  const preTarget = await ctx.prisma.user.findUnique({
    where: { id: studentId },
    select: { id: true, role: true, email: true, disabledReason: true },
  });
  if (!preTarget) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  if (preTarget.role !== 'STUDENT') {
    throw new ApiError(403, 'FORBIDDEN', 'Only student accounts can be anonymized.');
  }
  if (preTarget.disabledReason === 'anonymized' && preTarget.email.endsWith('@anonymized.invalid')) {
    throw new ApiError(409, 'STUDENT_ALREADY_ANONYMIZED', 'Student account has already been anonymized.');
  }

  const anonymizedEmail = `deleted-${studentId}@anonymized.invalid`;
  const anonymizedPhone = anonymizedPhoneForStudent(studentId);
  const unusablePasswordHash = await hashPassword(randomBytes(32).toString('hex'), ctx.auth.argon2);
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());

  const outcome = await withEntityLocks([`user:${studentId}`], async () =>
    ctx.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true, email: true, disabledReason: true },
      });
      if (!target) {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      if (target.role !== 'STUDENT') {
        throw new ApiError(403, 'FORBIDDEN', 'Only student accounts can be anonymized.');
      }
      if (target.disabledReason === 'anonymized' && target.email.endsWith('@anonymized.invalid')) {
        throw new ApiError(
          409,
          'STUDENT_ALREADY_ANONYMIZED',
          'Student account has already been anonymized.',
        );
      }

      // Step 1: Freeze account immediately (without setting terminal anonymized markers yet so
      // a mid-flight failure under non-atomic D1 remains safely retryable) and revoke active
      // sessions, tokens, playback, and subscriptions.
      await tx.user.update({
        where: { id: studentId },
        data: { disabledAt: now },
      });

      const activeSessions = await tx.authSession.findMany({
        where: { userId: studentId, revokedAt: null },
        select: { id: true },
      });
      const revokedIds = activeSessions.map((s) => s.id);
      if (revokedIds.length > 0) {
        await tx.authSession.updateMany({
          where: { userId: studentId, revokedAt: null },
          data: { revokedAt: now, revokeReason: 'account-anonymized' },
        });
        for (const sidChunk of chunkForIn(revokedIds, 4)) {
          await tx.refreshToken.updateMany({
            where: { sessionId: { in: sidChunk }, consumed: false },
            data: { consumed: true, consumedAt: now },
          });
        }
      }

      if (tx.passwordResetToken?.updateMany) {
        await tx.passwordResetToken.updateMany({
          where: { userId: studentId, usedAt: null },
          data: { usedAt: now },
        });
        await tx.passwordResetToken.updateMany({
          where: { userId: studentId, requestedIp: { not: null } },
          data: { requestedIp: null },
        });
      }

      if (tx.parentReportToken?.updateMany) {
        await tx.parentReportToken.updateMany({
          where: { studentId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.parentReportToken.updateMany({
          where: { studentId, label: { not: null } },
          data: { label: null },
        });
      }

      if (tx.lessonNote?.deleteMany) {
        await tx.lessonNote.deleteMany({
          where: { studentId },
        });
      }

      if (tx.lessonBookmark?.deleteMany) {
        await tx.lessonBookmark.deleteMany({
          where: { studentId },
        });
      }

      if (tx.assessmentDraft?.deleteMany) {
        await tx.assessmentDraft.deleteMany({
          where: { studentId },
        });
      }

      if (tx.sessionAnomalyReview?.deleteMany) {
        await tx.sessionAnomalyReview.deleteMany({
          where: { studentId },
        });
      }

      if (tx.playbackReference?.updateMany) {
        await tx.playbackReference.updateMany({
          where: { studentId, provider: 'NO_DRM', status: 'ACTIVE' },
          data: {
            status: 'TERMINATED',
            terminationStatus: 'COMPLETED',
            pendingEndReason: null,
            nextTerminationAt: null,
            endedAt: now,
          },
        });
      }

      let revokedSubscriptions = 0;
      if (tx.subscription?.updateMany) {
        const subRes = await tx.subscription.updateMany({
          where: { studentId, revokedAt: null },
          data: {
            revokedAt: now,
            revokedByUserId: adminUserId,
            revokedReason: 'account_anonymized',
          },
        });
        revokedSubscriptions = subRes.count;
      }

      // Step 2: Collect all private R2 object keys BEFORE nulling RechargeProof.storageKey and
      // persist DELETE markers in MaterialObject so cron guarantees eventual R2 cleanup on crash.
      const { proofRows, proofStorageKeys, essayStorageKeys } =
        await collectAndMarkStudentR2Keys(tx, studentId);

      // Step 3: Scrub StudentProfile, RechargeProof, and RechargeRequest PII while preserving
      // append-only financial/ledger records.
      if (tx.studentProfile?.updateMany) {
        await tx.studentProfile.updateMany({
          where: { userId: studentId },
          data: {
            parentPhone: '+20000000000',
            nationalIdCipher: null,
            nationalIdFingerprint: null,
            nationalIdLast4: null,
            schoolName: null,
          },
        });
      }

      if (proofRows.length > 0 && tx.rechargeProof?.updateMany) {
        for (const reqChunk of chunkForIn(
          proofRows.map((p) => p.requestId),
          4,
        )) {
          await tx.rechargeProof.updateMany({
            where: { requestId: { in: reqChunk } },
            data: { bytes: null, storageKey: null, cleanedAt: now },
          });
        }
      }
      if (tx.rechargeRequest?.updateMany) {
        await tx.rechargeRequest.updateMany({
          where: { studentId },
          data: {
            senderName: 'Deleted Student',
            senderPhone: '+20000000000',
            proofFilename: 'redacted',
          },
        });
      }

      // Scrub student-authored essay/assessment free-text answers after Step 2 has
      // already harvested any R2 essay image storageKeys for deletion.
      if (tx.assessmentSubmission?.updateMany) {
        await tx.assessmentSubmission.updateMany({
          where: { studentId },
          data: { answers: Prisma.DbNull },
        });
      }

      // Step 4 (Terminal): Commit User PII scrub + anonymized marker and mandatory AuditEvent.
      await tx.user.update({
        where: { id: studentId },
        data: {
          email: anonymizedEmail,
          phone: anonymizedPhone,
          displayName: 'Deleted Student',
          passwordHash: unusablePasswordHash,
          mustChangePassword: false,
          disabledAt: now,
          disabledReason: 'anonymized',
        },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: adminUserId,
          action: 'STUDENT_ANONYMIZED',
          entityType: 'User',
          entityId: studentId,
          metadata: {
            reason,
            revokedSessions: revokedIds.length,
            revokedSubscriptions,
            deletedProofCount: proofRows.length,
            deletedEssayImageCount: essayStorageKeys.length,
          },
        },
      });

      return {
        revokedIds,
        revokedSubscriptions,
        deletedProofCount: proofRows.length,
        proofStorageKeys,
        essayStorageKeys,
      };
    }),
  );

  // Step 5 (Post-commit best-effort): Push session tombstones + WS disconnects, then delete
  // private R2 objects (leaving MaterialObject in state='DELETE' on failure for cron retry).
  await publishRevokedSessions(ctx, studentId, outcome.revokedIds);
  await deleteAnonymizedR2Objects(ctx, studentId, [
    ...outcome.proofStorageKeys,
    ...outcome.essayStorageKeys,
  ]);

  return {
    studentId,
    anonymizedAt: now.toISOString(),
    revokedSessions: outcome.revokedIds.length,
    revokedSubscriptions: outcome.revokedSubscriptions,
    deletedProofCount: outcome.deletedProofCount,
    deletedEssayImageCount: outcome.essayStorageKeys.length,
  };
}
