import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import {
  deliverRechargeNotification,
  recordRecharge,
  recordRechargeSubmitted,
} from '../../notifications/producers.js';
import { pushLiveSignalToAdmins } from '../../notifications/live-signal.js';
import { Prisma } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import { auditBestEffort } from '../../catalog/audit.js';
import type { PaymentChannelConfig } from '../../../config.js';
import type { StorageClient } from '../../../infra/storage.js';
import { compensateEntry, getOrCreateWallet, lockWallet, postEntry } from '../ledger.js';
import {
  assertIdempotencyKey,
  assertNonEmptyString,
  assertPiastres,
  normalizeReference,
} from '../money.js';
import { validateProof, validateProofMeta } from '../proof.js';
import { MAX_PROOF_BYTES } from '../errors.js';
import type { RechargeReviewInput, RechargeSubmitInput } from '../types.js';
import { rejectUnknownFields } from '../../catalog/validation.js';
import { sameRechargeInput, type RechargeFingerprint } from './idempotency.js';
import { toStudentView } from './queries.js';

const MAX_PENDING_RECHARGES = 10;

const SUBMIT_FIELDS = new Set([
  'amountPiastres',
  'channel',
  'reference',
  'senderName',
  'senderPhone',
  'transferDate',
  'proofFilename',
  'proofMime',
  'proofBase64',
  'proofStorageKey',
  'idempotencyKey',
]);
const INTENT_FIELDS = new Set(['filename', 'mime', 'byteSize']);
const PROOF_UPLOAD_URL_TTL_SEC = 600;
const PROOF_FILENAME_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:jpg|png|pdf)$/i;

export function isValidDirectProofKey(studentId: string, key: string): boolean {
  if (!studentId || !key) return false;
  const prefix = `recharge-proofs/${studentId}/`;
  return key.startsWith(prefix) && PROOF_FILENAME_RE.test(key.slice(prefix.length));
}

/** Issue a short-lived presigned R2 PUT URL so students upload proof files directly to R2 (~0 Worker RAM). */
export async function createRechargeProofUploadIntent(
  prisma: PrismaClient,
  studentId: string,
  raw: unknown,
  storage?: StorageClient | null,
): Promise<{ storageKey: string; uploadUrl: string; contentType: string; maxBytes: number }> {
  if (!storage) {
    throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Direct proof upload is not configured.');
  }
  rejectUnknownFields(raw, INTENT_FIELDS);
  const body = (raw ?? {}) as Record<string, unknown>;
  const meta = validateProofMeta(body['filename'], body['mime'], body['byteSize']);
  const storageKey = `recharge-proofs/${studentId}/${randomUUID()}.${meta.ext}`;
  await prisma.materialObject.create({
    data: { storageKey, state: 'PENDING' },
  });
  const uploadUrl = storage.presign('PUT', storageKey, PROOF_UPLOAD_URL_TTL_SEC, meta.mime);
  return {
    storageKey,
    uploadUrl,
    contentType: meta.mime,
    maxBytes: MAX_PROOF_BYTES,
  };
}
const REVIEW_FIELDS = new Set(['decision', 'reason', 'receiptVerified']);

export function assertTransferDate(raw: unknown, nowMs = Date.now()): Date {
  if (typeof raw !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid transferDate.', { field: 'transferDate' });
  }
  const date = new Date(raw);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  let latestAllowed = nowMs;
  if (dateOnly) {
    // The form supplies a calendar day, not a future UTC timestamp.
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(nowMs));
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
    latestAllowed = Date.parse(`${part('year')}-${part('month')}-${part('day')}T00:00:00Z`);
  }
  if (
    Number.isNaN(date.getTime()) ||
    (dateOnly && date.toISOString().slice(0, 10) !== raw) ||
    date.getTime() > latestAllowed ||
    date.getTime() < new Date('2020-01-01').getTime()
  ) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid transferDate.', { field: 'transferDate' });
  }
  return date;
}

function assertSenderPhone(raw: unknown): string {
  if (
    typeof raw !== 'string' ||
    raw.trim().length < 6 ||
    raw.trim().length > 24 ||
    !/^[+0-9][0-9 ()-]*$/.test(raw.trim())
  ) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid senderPhone.', { field: 'senderPhone' });
  }
  return raw.trim();
}

/**
 * Student submits a manual recharge request. Creates zero wallet credit.
 * Idempotent on (studentId, idempotencyKey): identical replays return the
 * existing request; same key with different parameters is a 409 conflict.
 */
export async function submitRecharge(
  prisma: PrismaClient,
  channels: PaymentChannelConfig[],
  studentId: string,
  input: RechargeSubmitInput,
  storage?: StorageClient | null,
) {
  rejectUnknownFields(input, SUBMIT_FIELDS);
  if (channels.length === 0) {
    throw new ApiError(503, 'PAYMENT_UNCONFIGURED', 'Manual funding is not configured.');
  }
  if (
    input.channel !== 'INSTAPAY' &&
    input.channel !== 'BANK_TRANSFER' &&
    input.channel !== 'MOBILE_WALLET'
  ) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid channel.', { field: 'channel' });
  }
  if (!channels.some((c) => c.channel === input.channel)) {
    throw new ApiError(503, 'PAYMENT_UNCONFIGURED', 'This funding channel is not configured.');
  }
  const amountPiastres = assertPiastres(input.amountPiastres, 'amountPiastres');
  const senderName = assertNonEmptyString(input.senderName, 'senderName', 120);
  const senderPhone = assertSenderPhone(input.senderPhone);
  const transferDate = assertTransferDate(input.transferDate);
  const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
  const directKey =
    typeof input.proofStorageKey === 'string' && input.proofStorageKey.trim().length > 0
      ? input.proofStorageKey.trim()
      : null;

  let proofFilename: string;
  let proofMime: string;
  let proofSize: number;
  let proofHash: string;
  let proofBytes: Buffer | null = null;
  let resolvedStorageKey: string | null = null;

  if (directKey) {
    if (!storage) {
      throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Direct proof upload is not configured.');
    }
    if (!isValidDirectProofKey(studentId, directKey)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid proof storage key.', { field: 'proof' });
    }
    const meta = validateProofMeta(input.proofFilename, input.proofMime, 1);
    if (!directKey.toLowerCase().endsWith(`.${meta.ext}`)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Proof extension does not match uploaded key.', {
        field: 'proof',
      });
    }
    const head = await storage.headObject(directKey).catch(() => null);
    if (
      !head ||
      head.contentLength <= 0 ||
      head.contentLength > MAX_PROOF_BYTES ||
      !head.contentType ||
      head.contentType.split(';')[0]?.trim().toLowerCase() !== meta.mime
    ) {
      await prisma.materialObject
        .updateMany({ where: { storageKey: directKey, state: 'PENDING' }, data: { state: 'DELETE' } })
        .catch(() => undefined);
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        !head || head.contentLength <= 0
          ? 'Proof file was not uploaded. Please retry.'
          : 'Invalid proof file: file exceeds the 5 MiB limit or content type mismatch.',
        { field: 'proof' },
      );
    }
    proofFilename = meta.filename;
    proofMime = meta.mime;
    proofSize = head.contentLength;
    proofHash = createHash('sha256').update(directKey).digest('hex');
    resolvedStorageKey = directKey;
  } else {
    const proof = validateProof(input.proofFilename, input.proofMime, input.proofBase64);
    proofFilename = proof.filename;
    proofMime = proof.mime;
    proofSize = proof.bytes.length;
    proofHash = proof.hash;
    proofBytes = proof.bytes;
  }

  if (input.reference !== undefined && input.reference !== null && typeof input.reference !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Reference must be text.', { field: 'reference' });
  }
  const rawReference = typeof input.reference === 'string' ? input.reference.trim() : '';
  const referenceNorm =
    rawReference.length > 0
      ? normalizeReference(rawReference)
      : `AUTO${proofHash.slice(0, 12).toUpperCase()}`;
  const fingerprint: RechargeFingerprint = {
    amountPiastres,
    channel: input.channel,
    referenceNorm,
    senderName,
    senderPhone,
    transferDate,
    proofFilename,
    proofMime,
    proofSize,
    proofHash,
  };

  // Idempotency gate before insert: the same key returns the same request,
  // a reused key with different parameters conflicts explicitly.
  const prior = await prisma.rechargeRequest.findUnique({
    where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
  });
  if (prior) {
    if (!sameRechargeInput(prior, fingerprint)) {
      throw new ApiError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key was already used with different parameters.',
      );
    }
    return toStudentView(prior as unknown as Record<string, unknown>);
  }

  const requestId = randomUUID();
  const storageKey = resolvedStorageKey ?? (storage ? `recharge-proofs/${requestId}` : null);
  if (!resolvedStorageKey && storage && storageKey && proofBytes) {
    await prisma.materialObject.create({
      data: { storageKey, state: 'PENDING' },
    });
    await storage.putObject(storageKey, proofBytes, proofMime);
  }

  try {
    const result = await withEntityLocks([`wallet:${studentId}`], async (signal) =>
      prisma.$transaction(async (tx) => {
        if (signal.aborted) {
          throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Request lock expired; please retry.');
        }
        const existingInside = await tx.rechargeRequest.findUnique({
          where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
        });
        if (existingInside) {
          if (!sameRechargeInput(existingInside, fingerprint)) {
            throw new ApiError(
              409,
              'IDEMPOTENCY_CONFLICT',
              'Idempotency key was already used with different parameters.',
            );
          }
          return { request: existingInside, duplicate: true };
        }
        const pendingCount = await tx.rechargeRequest.count({
          where: { studentId, status: 'PENDING' },
        });
        if (pendingCount >= MAX_PENDING_RECHARGES) {
          throw new ApiError(
            429,
            'TOO_MANY_PENDING_REQUESTS',
            'You already have too many pending recharge requests awaiting review.',
          );
        }
        await getOrCreateWallet(tx, studentId);
        if (storageKey) {
          const claimed = await tx.materialObject.updateMany({
            where: { storageKey, state: 'PENDING' },
            data: { state: 'COMMITTED' },
          });
          if (claimed.count !== 1) {
            throw new ApiError(400, 'VALIDATION_ERROR', 'Proof upload expired or was already used.', {
              field: 'proof',
            });
          }
        }
        const request = await tx.rechargeRequest.create({
          data: {
            id: requestId,
            studentId,
            amountPiastres,
            channel: input.channel,
            referenceNorm,
            senderName,
            senderPhone,
            transferDate,
            proofFilename,
            proofMime,
            proofSize,
            proofHash,
            idempotencyKey,
          },
        });
        await tx.rechargeProof.create({
          data: {
            requestId: request.id,
            bytes: storageKey ? null : Uint8Array.from(proofBytes!),
            storageKey,
            mime: proofMime,
            size: proofSize,
            hash: proofHash,
          },
        });
        await auditBestEffort(tx, {
          actorUserId: studentId,
          action: 'RECHARGE_SUBMITTED',
          entityType: 'RechargeRequest',
          entityId: request.id,
          metadata: { amountPiastres, channel: input.channel },
        });
        return { request, duplicate: false };
      }),
    );
    if (!result.duplicate) {
      await recordRechargeSubmitted(
        prisma,
        result.request.id,
        input.senderName.trim(),
        amountPiastres,
        result.request.createdAt,
      ).catch(() => pushLiveSignalToAdmins(prisma));
    }
    return toStudentView(result.request as unknown as Record<string, unknown>);
  } catch (err) {
    const persisted = await prisma.rechargeProof
      .findUnique({ where: { requestId }, select: { requestId: true } })
      .catch(() => ({ requestId }));
    if (!persisted) {
      await prisma.rechargeRequest.deleteMany({ where: { id: requestId } }).catch(() => undefined);
      if (storage && storageKey) {
        // Only delete the R2 object if we still own it in PENDING state (never delete another request's COMMITTED proof).
        const marked = await prisma.materialObject
          .updateMany({ where: { storageKey, state: 'PENDING' }, data: { state: 'DELETE' } })
          .catch(() => ({ count: 0 }));
        if (marked.count > 0) {
          await storage.deleteObject(storageKey).catch(() => undefined);
        }
      }
    }
    const record = err as { code?: unknown; meta?: { target?: unknown }; message?: unknown } | null;
    const rawMessage = typeof record?.message === 'string' ? record.message : '';
    const isUnique =
      (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') ||
      record?.code === 'P2002' ||
      rawMessage.includes('UNIQUE constraint failed');
    if (isUnique) {
      // Check idempotency winner FIRST so concurrent identical retries converge cleanly.
      const winner = await prisma.rechargeRequest.findUnique({
        where: { studentId_idempotencyKey: { studentId, idempotencyKey } },
      });
      if (winner) {
        if (!sameRechargeInput(winner, fingerprint)) {
          throw new ApiError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Idempotency key was already used with different parameters.',
          );
        }
        return toStudentView(winner as unknown as Record<string, unknown>);
      }
      const rawTarget = record?.meta?.target;
      const targetText = Array.isArray(rawTarget)
        ? rawTarget.map(String).join(' ')
        : typeof rawTarget === 'string'
          ? rawTarget
          : rawMessage;
      if (targetText.includes('channel') || targetText.includes('referenceNorm')) {
        throw new ApiError(
          409,
          'DUPLICATE_REFERENCE',
          'This transfer reference was already submitted for the channel.',
        );
      }
    }
    throw err;
  }
}

/**
 * Admin reviews a pending request. APPROVE atomically flips exactly one
 * PENDING row, credits once (unique ledger ref guards concurrency), and
 * audits. Credit uses the STORED amount — reviewers cannot alter it.
 * REJECT requires a reason and is immutable.
 */
export async function reviewRecharge(
  prisma: PrismaClient,
  reviewerId: string,
  requestId: string,
  input: RechargeReviewInput,
) {
  rejectUnknownFields(input, REVIEW_FIELDS);
  if (input.decision === 'APPROVE' && input.receiptVerified !== true) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Independent receipt verification must be confirmed.',
      { field: 'receiptVerified' },
    );
  }
  if (input.decision !== 'APPROVE' && input.decision !== 'REJECT') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid decision.', { field: 'decision' });
  }
  if (input.decision === 'APPROVE' && input.reason !== undefined) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'reason is only valid for rejection.', {
      field: 'reason',
    });
  }
  const reason =
    input.decision === 'REJECT' ? assertNonEmptyString(input.reason, 'reason', 500) : undefined;

  let preCheck = await prisma.rechargeRequest.findUnique({
    where: { id: requestId },
    select: { studentId: true },
  });
  if (!preCheck) {
    preCheck = await withEntityLocks([`recharge:${requestId}`], () =>
      prisma.rechargeRequest.findUnique({
        where: { id: requestId },
        select: { studentId: true },
      }),
    );
  }
  if (!preCheck) throw new ApiError(404, 'NOT_FOUND', 'Recharge request not found.');
  const lockKeys = [`recharge:${requestId}`, `wallet:${preCheck.studentId}`];
  const outcome = await withEntityLocks(lockKeys, (signal) => prisma.$transaction(async (tx) => {
    if (signal.aborted) {
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Review lock expired; please retry.');
    }
    const current = await tx.rechargeRequest.findUnique({ where: { id: requestId } });
    if (!current) throw new ApiError(404, 'NOT_FOUND', 'Recharge request not found.');
    if (current.status !== 'PENDING') {
      throw new ApiError(409, 'ALREADY_REVIEWED', `Request was already ${current.status}.`, {
        status: current.status,
      });
    }
    let postedCredit = false;
    let creditedWalletId: string | null = null;
    if (input.decision === 'APPROVE') {
      const wallet = await lockWallet(tx, current.studentId);
      // Credit before flipping status so a failed postEntry on D1 never leaves the request APPROVED without credit.
      // Check existing ledger ref first so a retry after an interrupted status flip never double-credits.
      const existingEntry = await tx.walletLedgerEntry.findUnique({
        where: { refType_refId: { refType: 'RECHARGE', refId: current.id } },
        select: { id: true },
      });
      if (!existingEntry) {
        await postEntry(
          tx,
          wallet.id,
          current.amountPiastres,
          'CREDIT_RECHARGE',
          'RECHARGE',
          current.id,
        );
        postedCredit = true;
        creditedWalletId = wallet.id;
      }
    } else {
      const existingCredit = await tx.walletLedgerEntry.findUnique({
        where: { refType_refId: { refType: 'RECHARGE', refId: current.id } },
        select: { id: true },
      });
      if (existingCredit) {
        throw new ApiError(
          409,
          'RECHARGE_CREDIT_EXISTS',
          'A ledger credit already exists for this request from an interrupted approval; retry approval or reconcile before rejecting.',
        );
      }
    }
    // Atomic compare-and-set: exactly one PENDING row flips, losers see 0.
    const flipped = await tx.rechargeRequest.updateMany({
      where: { id: requestId, status: 'PENDING' },
      data:
        input.decision === 'APPROVE'
          ? { status: 'APPROVED', reviewerId, reviewedAt: new Date() }
          : {
              status: 'REJECTED',
              reviewerId,
              reviewedAt: new Date(),
              rejectReason: reason as string,
            },
    });
    if (flipped.count === 0) {
      if (postedCredit && creditedWalletId) {
        await compensateEntry(
          tx,
          creditedWalletId,
          current.amountPiastres,
          'RECHARGE',
          current.id,
        ).catch(() => undefined);
      }
      const latest = await tx.rechargeRequest.findUnique({ where: { id: requestId } });
      if (!latest) throw new ApiError(404, 'NOT_FOUND', 'Recharge request not found.');
      throw new ApiError(409, 'ALREADY_REVIEWED', `Request was already ${latest.status}.`, {
        status: latest.status,
      });
    }
    const request = await tx.rechargeRequest.findUniqueOrThrow({ where: { id: requestId } });
    // Recharge is already credited + flipped; isolate audit/notification errors so
    // an audit glitch never drops the student notification or fails the committed approval.
    await auditBestEffort(tx, {
      actorUserId: reviewerId,
      action: input.decision === 'APPROVE' ? 'RECHARGE_APPROVED' : 'RECHARGE_REJECTED',
      entityType: 'RechargeRequest',
      entityId: request.id,
      metadata:
        input.decision === 'APPROVE'
          ? { amountPiastres: request.amountPiastres, channel: request.channel }
          : { channel: request.channel },
    });
    const pendingNotification = await recordRecharge(tx, request.id).catch(() => null);
    return { request, pendingNotification };
  }));
  if (outcome.pendingNotification) {
    await deliverRechargeNotification(prisma, outcome.pendingNotification);
  }
  return toStudentView(outcome.request as unknown as Record<string, unknown>);
}
