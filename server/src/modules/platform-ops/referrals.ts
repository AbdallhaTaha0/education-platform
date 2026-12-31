import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import {
  rateLimit,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
  requireStudent,
} from '../identity/middleware.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { lockWallet, postEntry } from '../wallet/ledger.js';
import { auditBestEffort } from '../catalog/audit.js';
import { actorId } from './shared.js';

export const REFERRAL_REWARD_PIASTRES = 2500; // 25 EGP each
export const MIN_QUALIFYING_PURCHASE_PIASTRES = 5000; // 50 EGP minimum first purchase
export const MAX_MONTHLY_REFERRAL_REWARDS = 10;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateReferralCode(): string {
  const bytes = randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return `FAYQ-${suffix}`;
}

export async function getOrCreateReferralCode(prisma: PrismaClient, studentId: string) {
  const existing = await prisma.referralCode.findUnique({ where: { studentId } });
  if (existing) return existing;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateReferralCode();
    try {
      return await prisma.referralCode.create({
        data: { studentId, code },
      });
    } catch {
      const raced = await prisma.referralCode.findUnique({ where: { studentId } });
      if (raced) return raced;
    }
  }
  throw new ApiError(500, 'REFERRAL_CODE_FAILED', 'Unable to generate referral code.');
}

/**
 * Grant referral rewards to both referrer and referred student after the referred
 * student completes their first qualifying paid purchase. Idempotent and safe to
 * invoke best-effort after purchase completion.
 */
export async function grantReferralRewardIfEligible(
  prisma: PrismaClient,
  referredStudentId: string,
  purchaseId: string,
  paidPiastres: number,
  now: Date = new Date(),
): Promise<boolean> {
  if (!Number.isSafeInteger(paidPiastres) || paidPiastres < MIN_QUALIFYING_PURCHASE_PIASTRES) {
    return false;
  }
  const claim = await prisma.referralReward.findUnique({
    where: { referredStudentId },
    select: { id: true, referrerId: true, status: true },
  });
  if (!claim || claim.status !== 'PENDING' || claim.referrerId === referredStudentId) {
    return false;
  }

  const lockKeys = [
    `referral:${referredStudentId}`,
    `wallet:${claim.referrerId}`,
    `wallet:${referredStudentId}`,
  ].sort();

  return withEntityLocks(lockKeys, async () => {
    const fresh = await prisma.referralReward.findUnique({
      where: { referredStudentId },
      select: { id: true, referrerId: true, status: true, code: true },
    });
    if (!fresh || fresh.status !== 'PENDING' || fresh.referrerId === referredStudentId) {
      return false;
    }

    const referrerUser = await prisma.user.findUnique({
      where: { id: fresh.referrerId },
      select: { role: true, disabledAt: true },
    });
    if (!referrerUser || referrerUser.role !== 'STUDENT' || referrerUser.disabledAt !== null) {
      return false;
    }

    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthlyCount = await prisma.referralReward.count({
      where: {
        referrerId: fresh.referrerId,
        status: 'REWARDED',
        rewardedAt: { gte: monthStart },
      },
    });
    if (monthlyCount >= MAX_MONTHLY_REFERRAL_REWARDS) {
      return false;
    }

    const txResult = await prisma.$transaction(async (tx) => {
      const [referrerWallet, referredWallet] = await Promise.all([
        lockWallet(tx, fresh.referrerId),
        lockWallet(tx, referredStudentId),
      ]);
      const referrerRefId = `${fresh.id}:referrer`;
      const referredRefId = `${fresh.id}:referred`;
      const [existingReferrerEntry, existingReferredEntry] = await Promise.all([
        tx.walletLedgerEntry.findUnique({
          where: { refType_refId: { refType: 'REFERRAL_REWARD', refId: referrerRefId } },
          select: { id: true },
        }),
        tx.walletLedgerEntry.findUnique({
          where: { refType_refId: { refType: 'REFERRAL_REWARD', refId: referredRefId } },
          select: { id: true },
        }),
      ]);
      if (!existingReferrerEntry) {
        await postEntry(
          tx,
          referrerWallet.id,
          REFERRAL_REWARD_PIASTRES,
          'CREDIT_REFERRAL',
          'REFERRAL_REWARD',
          referrerRefId,
        );
      }
      if (!existingReferredEntry) {
        await postEntry(
          tx,
          referredWallet.id,
          REFERRAL_REWARD_PIASTRES,
          'CREDIT_REFERRAL',
          'REFERRAL_REWARD',
          referredRefId,
        );
      }
      const transitioned = await tx.referralReward.updateMany({
        where: { id: fresh.id, status: 'PENDING' },
        data: {
          status: 'REWARDED',
          purchaseId,
          referrerRewardPiastres: REFERRAL_REWARD_PIASTRES,
          referredRewardPiastres: REFERRAL_REWARD_PIASTRES,
          rewardedAt: now,
        },
      });
      if (transitioned.count !== 1) return false;
      await auditBestEffort(tx, {
        actorUserId: referredStudentId,
        action: 'REFERRAL_REWARDED',
        entityType: 'ReferralReward',
        entityId: fresh.id,
        metadata: {
          referrerId: fresh.referrerId,
          referredStudentId,
          purchaseId,
          rewardPiastresEach: REFERRAL_REWARD_PIASTRES,
        },
      });
      return true;
    });
    return txResult;
  });
}

export function createReferralsRouter(prisma: PrismaClient): Router {
  const router = Router();
  const studentRead = [requireAuth, requireStudent];
  const studentWrite = [requireOrigin, requireAuth, requireStudent, requireSessionCsrf];

  router.get('/referrals/me', ...studentRead, async (req, res, next) => {
    try {
      const studentId = actorId(req);
      const [codeRow, sentRewards, claimed] = await Promise.all([
        getOrCreateReferralCode(prisma, studentId),
        prisma.referralReward.findMany({
          where: { referrerId: studentId },
          select: { status: true, referrerRewardPiastres: true },
        }),
        prisma.referralReward.findUnique({
          where: { referredStudentId: studentId },
          select: { code: true, status: true, referredRewardPiastres: true },
        }),
      ]);

      const rewardedCount = sentRewards.filter((r) => r.status === 'REWARDED').length;
      const earnedPiastres = sentRewards
        .filter((r) => r.status === 'REWARDED')
        .reduce((acc, r) => acc + r.referrerRewardPiastres, 0);

      res.setHeader('Cache-Control', 'no-store');
      res.json(
        ok({
          code: codeRow.code,
          rewardPiastresEach: REFERRAL_REWARD_PIASTRES,
          minPurchasePiastres: MIN_QUALIFYING_PURCHASE_PIASTRES,
          invitedCount: sentRewards.length,
          rewardedCount,
          earnedPiastres,
          claimed: claimed
            ? {
                code: claimed.code,
                status: claimed.status,
                rewardPiastres: claimed.referredRewardPiastres,
              }
            : null,
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/referrals/claim',
    ...studentWrite,
    rateLimit('referral-claim', { windowSec: 60, max: 10 }),
    async (req, res, next) => {
      try {
        const studentId = actorId(req);
        const rawCode = (req.body as Record<string, unknown> | undefined)?.['code'];
        const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
        if (!/^FAYQ-[A-Z0-9]{4,12}$/.test(code)) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid referral code format.');
        }

        const referrerCode = await prisma.referralCode.findUnique({
          where: { code },
          select: { studentId: true, code: true },
        });
        if (!referrerCode) {
          throw new ApiError(404, 'NOT_FOUND', 'Referral code not found.');
        }
        if (referrerCode.studentId === studentId) {
          throw new ApiError(400, 'SELF_REFERRAL', 'You cannot use your own referral code.');
        }
        const referrerUser = await prisma.user.findUnique({
          where: { id: referrerCode.studentId },
          select: { role: true, disabledAt: true },
        });
        if (!referrerUser || referrerUser.role !== 'STUDENT' || referrerUser.disabledAt !== null) {
          throw new ApiError(404, 'NOT_FOUND', 'Referral code not found.');
        }

        const created = await withEntityLocks([`referral:${studentId}`], async () => {
          const existingClaim = await prisma.referralReward.findUnique({
            where: { referredStudentId: studentId },
            select: { id: true },
          });
          if (existingClaim) {
            throw new ApiError(409, 'REFERRAL_ALREADY_CLAIMED', 'You have already claimed a referral code.');
          }

          const [priorCoursePurchase, priorPackagePurchase] = await Promise.all([
            prisma.purchase.count({ where: { studentId, pricePiastres: { gt: 0 } } }),
            prisma.packagePurchase.count({ where: { studentId, pricePiastres: { gt: 0 } } }),
          ]);
          if (priorCoursePurchase > 0 || priorPackagePurchase > 0) {
            throw new ApiError(
              409,
              'ALREADY_PURCHASED',
              'Referral codes can only be applied before your first paid purchase.',
            );
          }

          try {
            return await prisma.referralReward.create({
              data: {
                referrerId: referrerCode.studentId,
                referredStudentId: studentId,
                code: referrerCode.code,
                status: 'PENDING',
              },
              select: { id: true, code: true, status: true },
            });
          } catch (err) {
            const codeErr = (err as { code?: unknown; message?: unknown } | null)?.code;
            const msgErr = String((err as { message?: unknown } | null)?.message ?? '');
            if (codeErr === 'P2002' || msgErr.includes('UNIQUE constraint failed')) {
              throw new ApiError(409, 'REFERRAL_ALREADY_CLAIMED', 'You have already claimed a referral code.');
            }
            throw err;
          }
        });

        await auditBestEffort(prisma, {
          actorUserId: studentId,
          action: 'REFERRAL_CLAIMED',
          entityType: 'ReferralReward',
          entityId: created.id,
          metadata: { code: created.code, referrerId: referrerCode.studentId },
        });

        res.status(201).json(
          ok({
            code: created.code,
            status: created.status,
            rewardPiastresEach: REFERRAL_REWARD_PIASTRES,
            minPurchasePiastres: MIN_QUALIFYING_PURCHASE_PIASTRES,
          }),
        );
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
