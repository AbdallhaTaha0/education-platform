import type { IdentityContext } from '../service.js';
import { chunkForIn } from '../../../infra/d1-chunk.js';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { ApiError } from '../errors.js';
import {
  parseAccountStatusPayload,
  publishRevokedSessions,
  UUID_PATTERN,
} from './shared.js';

export async function studentDirectory(ctx: IdentityContext, query: Record<string, unknown>) {
  const search = typeof query.q === 'string' ? query.q.trim() : ''; const after = typeof query.cursor === 'string' ? query.cursor : '';
  const status = typeof query.status === 'string' ? query.status.trim() : 'all';
  if (!['all', 'active', 'disabled'].includes(status)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid status filter.');
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (typeof query.limit !== 'undefined' && (typeof query.limit !== 'string' || !/^[1-9]\d*$/.test(query.limit) || limit > 50)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid page size.');
  if (search.length > 100 || (after && !/^[0-9a-f-]{36}$/i.test(after))) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid search or cursor.');
  const students = await ctx.prisma.user.findMany({
    where: {
      role: 'STUDENT',
      ...(status === 'active' ? { disabledAt: null } : status === 'disabled' ? { disabledAt: { not: null } } : {}),
      ...(after ? { id: { gt: after } } : {}),
      ...(search ? { OR: [{ displayName: { contains: search } }, { email: { contains: search } }, { phone: { contains: search } }] } : {}),
    },
    orderBy: { id: 'asc' },
    take: limit + 1,
    select: { id: true, displayName: true, email: true, phone: true, createdAt: true, disabledAt: true, disabledReason: true },
  });
  return { students: students.slice(0, limit), nextCursor: students.length > limit ? students[limit - 1]!.id : null };
}

/** Read-only admin wallet/ledger/purchase inspection (OD-2=A: no write/adjustment routes). */
export async function readStudentWalletAdmin(ctx: IdentityContext, studentId: string) {
  if (!UUID_PATTERN.test(studentId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  const student = await ctx.prisma.user.findUnique({
    where: { id: studentId },
    select: { id: true, role: true, displayName: true, email: true },
  });
  if (!student || student.role !== 'STUDENT') {
    throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
  }
  const wallet = await ctx.prisma.wallet.findUnique({
    where: { userId: studentId },
    select: { id: true, balancePiastres: true, updatedAt: true },
  });
  const [ledgerAgg, entries, purchases, packagePurchases] = await Promise.all([
    wallet && ctx.prisma.walletLedgerEntry?.aggregate
      ? ctx.prisma.walletLedgerEntry.aggregate({
          where: { walletId: wallet.id },
          _sum: { amountPiastres: true },
        })
      : Promise.resolve({ _sum: { amountPiastres: 0 } }),
    wallet
      ? ctx.prisma.walletLedgerEntry.findMany({
          where: { walletId: wallet.id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 50,
          select: {
            id: true,
            amountPiastres: true,
            entryType: true,
            refType: true,
            refId: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    ctx.prisma.purchase.findMany({
      where: { studentId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: {
        id: true,
        courseId: true,
        planId: true,
        pricePiastres: true,
        accessMode: true,
        durationDays: true,
        accessEndsAt: true,
        createdAt: true,
      },
    }),
    ctx.prisma.packagePurchase?.findMany
      ? ctx.prisma.packagePurchase.findMany({
          where: { studentId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 50,
          select: {
            id: true,
            packageId: true,
            titleAr: true,
            titleEn: true,
            pricePiastres: true,
            endsAt: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
  ]);
  const balancePiastres = wallet?.balancePiastres ?? 0;
  const ledgerBalancePiastres = ledgerAgg._sum.amountPiastres ?? 0;
  return {
    readOnly: true as const,
    studentId: student.id,
    balancePiastres,
    ledgerBalancePiastres,
    matches: balancePiastres === ledgerBalancePiastres,
    updatedAt: wallet ? wallet.updatedAt.toISOString() : null,
    entries: entries.map((e) => ({
      id: e.id,
      amountPiastres: e.amountPiastres,
      entryType: e.entryType,
      refType: e.refType,
      refId: e.refId,
      createdAt: e.createdAt.toISOString(),
    })),
    purchases: purchases.map((p) => ({
      id: p.id,
      courseId: p.courseId,
      planId: p.planId,
      pricePiastres: p.pricePiastres,
      accessMode: p.accessMode,
      durationDays: p.durationDays,
      accessEndsAt: p.accessEndsAt ? p.accessEndsAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
    })),
    packagePurchases: packagePurchases.map((p) => ({
      id: p.id,
      packageId: p.packageId,
      titleAr: p.titleAr,
      titleEn: p.titleEn,
      pricePiastres: p.pricePiastres,
      endsAt: p.endsAt.toISOString(),
      createdAt: p.createdAt.toISOString(),
    })),
  };
}

export async function setStudentAccountStatus(
  ctx: IdentityContext,
  adminUserId: string,
  studentId: string,
  raw: unknown,
): Promise<{ student: { id: string; disabledAt: Date | null; disabledReason: string | null }; revokedSessions: number }> {
  const { disabled, reason } = parseAccountStatusPayload(raw, studentId, 'Student not found.');
  const now = new Date(ctx.clock ? ctx.clock() : Date.now());
  const { student, revokedIds } = await withEntityLocks([`user:${studentId}`], async () =>
    ctx.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true, disabledReason: true },
      });
      if (!target || target.role !== 'STUDENT') {
        throw new ApiError(404, 'NOT_FOUND', 'Student not found.');
      }
      if (!disabled && target.disabledReason === 'anonymized') {
        throw new ApiError(
          409,
          'STUDENT_ALREADY_ANONYMIZED',
          'Anonymized student accounts cannot be re-enabled.',
        );
      }
      const updated = await tx.user.update({
        where: { id: studentId },
        data: {
          disabledAt: disabled ? now : null,
          disabledReason: disabled ? reason : null,
        },
        select: { id: true, disabledAt: true, disabledReason: true },
      });
      let revokedSessionIds: string[] = [];
      if (disabled) {
        const active = await tx.authSession.findMany({
          where: { userId: studentId, revokedAt: null },
          select: { id: true },
        });
        revokedSessionIds = active.map((s) => s.id);
        if (revokedSessionIds.length > 0) {
          await tx.authSession.updateMany({
            where: { userId: studentId, revokedAt: null },
            data: { revokedAt: now, revokeReason: 'account-disabled' },
          });
          for (const sidChunk of chunkForIn(revokedSessionIds, 4)) {
            await tx.refreshToken.updateMany({
              where: { sessionId: { in: sidChunk }, consumed: false },
              data: { consumed: true, consumedAt: now },
            });
          }
        }
        if (tx.playbackReference?.updateMany) {
          await tx.playbackReference
            .updateMany({
              where: { studentId, provider: 'NO_DRM', status: 'ACTIVE' },
              data: {
                status: 'TERMINATED',
                terminationStatus: 'COMPLETED',
                pendingEndReason: null,
                nextTerminationAt: null,
                endedAt: now,
              },
            })
            .catch(() => undefined);
        }
      }
      await tx.auditEvent.create({
        data: {
          actorUserId: adminUserId,
          action: disabled ? 'STUDENT_ACCOUNT_DISABLED' : 'STUDENT_ACCOUNT_ENABLED',
          entityType: 'User',
          entityId: studentId,
          metadata: { disabled, ...(reason ? { reason } : {}), revokedSessions: revokedSessionIds.length },
        },
      });
      return { student: updated, revokedIds: revokedSessionIds };
    }),
  );
  await publishRevokedSessions(ctx, studentId, revokedIds);
  return { student, revokedSessions: revokedIds.length };
}
