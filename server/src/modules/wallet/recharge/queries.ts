import type { PrismaClient, Prisma } from '@prisma/client';
import { pageInfo, type ListPage } from '../../../list-pagination.js';
import { ApiError } from '../../identity/errors.js';
import { PROOF_RETENTION_DAYS } from '../errors.js';
import type { TxClient } from '../types.js';

/** Scheduled proof-deletion date: 180 days after review, else null. */
export function proofDeletionDate(reviewedAt: Date | null): string | null {
  if (!reviewedAt) return null;
  return new Date(reviewedAt.getTime() + PROOF_RETENTION_DAYS * 86_400_000).toISOString();
}

/** Student-safe view: metadata only, never proof bytes. */
export function toStudentView(row: Record<string, unknown>) {
  return {
    id: row['id'],
    amountPiastres: row['amountPiastres'],
    channel: row['channel'],
    status: row['status'],
    createdAt: (row['createdAt'] as Date).toISOString(),
    reviewedAt: row['reviewedAt'] ? (row['reviewedAt'] as Date).toISOString() : null,
    rejectReason: row['rejectReason'] ?? null,
    proofFilename: row['proofFilename'],
    proofDeletionDate: proofDeletionDate(row['reviewedAt'] as Date | null),
  };
}

async function assertOwnRequest(tx: TxClient, studentId: string, requestId: string) {
  const row = await (tx as PrismaClient).rechargeRequest.findUnique({ where: { id: requestId } });
  if (!row || row.studentId !== studentId)
    throw new ApiError(404, 'NOT_FOUND', 'Recharge request not found.');
  return row;
}

export async function getOwnRequest(prisma: PrismaClient, studentId: string, requestId: string) {
  const row = await assertOwnRequest(prisma, studentId, requestId);
  return toStudentView(row as unknown as Record<string, unknown>);
}

export async function listOwnRequests(prisma: PrismaClient, studentId: string, limit = 50, skip = 0) {
  const rows = await prisma.rechargeRequest.findMany({
    where: { studentId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip,
    take: Math.min(Math.max(limit, 1), 100),
  });
  return rows.map((r) => toStudentView(r as unknown as Record<string, unknown>));
}

export async function getRequestForReview(prisma: PrismaClient, requestId: string) {
  const row = await prisma.rechargeRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      studentId: true,
      amountPiastres: true,
      channel: true,
      status: true,
      createdAt: true,
      reviewedAt: true,
      rejectReason: true,
      proofFilename: true,
      proofSize: true,
      referenceNorm: true,
      senderName: true,
      senderPhone: true,
      transferDate: true,
    },
  });
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Recharge request not found.');
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    transferDate: row.transferDate.toISOString(),
  };
}

export async function listRequestsForReview(
  prisma: PrismaClient,
  filter: ReviewFilter,
  limit = 50,
  skip = 0,
) {
  const rows = await prisma.rechargeRequest.findMany({
    where: reviewWhere(filter),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip,
    take: Math.min(Math.max(limit, 1), 100),
    select: {
      id: true,
      studentId: true,
      amountPiastres: true,
      channel: true,
      status: true,
      createdAt: true,
      reviewedAt: true,
      rejectReason: true,
      proofFilename: true,
      proofSize: true,
      referenceNorm: true,
      senderName: true,
      senderPhone: true,
      transferDate: true,
    },
  });
  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
    transferDate: r.transferDate.toISOString(),
    proofDeletionDate: proofDeletionDate(r.reviewedAt),
  }));
}

type ReviewFilter = { status?: 'PENDING' | 'APPROVED' | 'REJECTED'; channel?: string; search?: string; date?: string };
function reviewWhere(filter: ReviewFilter): Prisma.RechargeRequestWhereInput {
  return { ...(filter.status ? { status: filter.status } : {}),
    ...(filter.channel === 'INSTAPAY' || filter.channel === 'BANK_TRANSFER' || filter.channel === 'MOBILE_WALLET' ? { channel: filter.channel } : {}),
    ...(filter.search
      ? {
          OR: [
            { senderName: { contains: filter.search } },
            { senderPhone: { contains: filter.search } },
            { referenceNorm: { contains: filter.search } },
            { student: { displayName: { contains: filter.search } } },
            { student: { email: { contains: filter.search } } },
          ],
        }
      : {}),
    ...(filter.date ? { transferDate: { gte: new Date(`${filter.date}T00:00:00Z`), lt: new Date(Date.parse(`${filter.date}T00:00:00Z`) + 86400000) } } : {}) };
}
export async function ownRequestPage(prisma: PrismaClient, studentId: string, input: ListPage) {
  const pagination = pageInfo(input, await prisma.rechargeRequest.count({ where: { studentId } }));
  return { requests: await listOwnRequests(prisma, studentId, pagination.pageSize, (pagination.page - 1) * pagination.pageSize), pagination };
}
export async function reviewRequestPage(prisma: PrismaClient, filter: ReviewFilter, input: ListPage) {
  const scope = { ...filter, search: input.search, date: input.date };
  const pagination = pageInfo(input, await prisma.rechargeRequest.count({ where: reviewWhere(scope) }));
  return { requests: await listRequestsForReview(prisma, scope, pagination.pageSize, (pagination.page - 1) * pagination.pageSize), pagination };
}

/** Admin-only proof bytes with safe preview/download headers. Never for students. */
export async function getProofBytes(prisma: PrismaClient, requestId: string, storage?: import('../../../infra/storage.js').StorageClient | null) {
  const proof = await prisma.rechargeProof.findUnique({ where: { requestId } });
  if (!proof || (proof.bytes === null && proof.storageKey === null))
    throw new ApiError(404, 'NOT_FOUND', 'Proof is no longer available.');
  if (proof.storageKey !== null) {
    if (!storage) throw new ApiError(503, 'STORAGE_UNCONFIGURED', 'Proof storage is not configured.');
    const obj = await storage.getObject(proof.storageKey);
    return { bytes: Buffer.from(obj.body), mime: proof.mime, size: proof.size };
  }
  return { bytes: Buffer.from(proof.bytes!), mime: proof.mime, size: proof.size };
}
