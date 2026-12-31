import type { Prisma } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import { MAX_RECHARGE_PIASTRES } from '../../wallet/errors.js';
import { ALLOWED_DISCOUNT_TYPES } from '../shared.js';

export function serializeCoupon<
  T extends { expiresAt: Date | null; createdAt: Date; updatedAt: Date },
>(coupon: T) {
  return {
    ...coupon,
    expiresAt: coupon.expiresAt ? coupon.expiresAt.toISOString() : null,
    createdAt: coupon.createdAt.toISOString(),
    updatedAt: coupon.updatedAt.toISOString(),
  };
}

export function parseCreateCouponBody(body: Record<string, unknown>) {
  const rawCode = typeof body['code'] === 'string' ? body['code'].trim().toUpperCase() : '';
  if (!/^[A-Z0-9_-]{3,32}$/.test(rawCode)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Coupon code must be 3–32 letters/numbers.', {
      field: 'code',
    });
  }
  const rawType = body['discountType'];
  if (typeof rawType !== 'string' || !ALLOWED_DISCOUNT_TYPES.has(rawType)) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Invalid discountType. Must be PERCENT, FIXED_PIASTRES, or WALLET_CREDIT_PIASTRES.',
      { field: 'discountType' },
    );
  }
  const discountType = rawType as 'PERCENT' | 'FIXED_PIASTRES' | 'WALLET_CREDIT_PIASTRES';
  const parseStrictPositiveInt = (raw: unknown, field: string, message: string): number => {
    if (
      typeof raw !== 'number' &&
      !(typeof raw === 'string' && /^[1-9]\d*$/.test(raw.trim()))
    ) {
      throw new ApiError(400, 'VALIDATION_ERROR', message, { field });
    }
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', message, { field });
    }
    return n;
  };
  const discountValue = parseStrictPositiveInt(
    body['discountValue'],
    'discountValue',
    'Invalid discount value.',
  );
  if (discountType === 'PERCENT' && discountValue > 100) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Percent discount cannot exceed 100.', {
      field: 'discountValue',
    });
  }
  if (discountType !== 'PERCENT' && discountValue > MAX_RECHARGE_PIASTRES) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      `Discount value cannot exceed ${MAX_RECHARGE_PIASTRES} piastres.`,
      { field: 'discountValue' },
    );
  }
  const maxRedemptions =
    body['maxRedemptions'] === null || body['maxRedemptions'] === undefined || body['maxRedemptions'] === ''
      ? null
      : parseStrictPositiveInt(body['maxRedemptions'], 'maxRedemptions', 'Invalid max redemptions.');
  const expiresAt =
    typeof body['expiresAt'] === 'string' && body['expiresAt'].trim()
      ? new Date(body['expiresAt'])
      : null;
  if (expiresAt && Number.isNaN(expiresAt.getTime())) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid expiry date.', { field: 'expiresAt' });
  }
  const courseId =
    discountType === 'WALLET_CREDIT_PIASTRES'
      ? null
      : typeof body['courseId'] === 'string' && body['courseId'].trim()
        ? body['courseId'].trim()
        : null;

  return {
    code: rawCode,
    discountType,
    discountValue,
    maxRedemptions,
    expiresAt,
    courseId,
  };
}

export function parseUpdateCouponBody(
  body: Record<string, unknown>,
  existing: { redeemedCount: number; discountType: string },
): Prisma.CouponUpdateInput {
  const data: Prisma.CouponUpdateInput = {};
  if ('active' in body) {
    if (typeof body['active'] !== 'boolean') {
      throw new ApiError(400, 'VALIDATION_ERROR', 'active boolean is required.', { field: 'active' });
    }
    data.active = body['active'];
  }
  if ('maxRedemptions' in body) {
    const raw = body['maxRedemptions'];
    let maxRedemptions: number | null;
    if (raw === null || raw === '') {
      maxRedemptions = null;
    } else if (
      typeof raw !== 'number' &&
      !(typeof raw === 'string' && /^[1-9]\d*$/.test(raw.trim()))
    ) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid max redemptions.', { field: 'maxRedemptions' });
    } else {
      maxRedemptions = Number(raw);
    }
    if (maxRedemptions !== null && (!Number.isInteger(maxRedemptions) || maxRedemptions <= 0)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid max redemptions.', { field: 'maxRedemptions' });
    }
    if (maxRedemptions !== null && maxRedemptions < existing.redeemedCount) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'maxRedemptions cannot be lower than current redeemedCount.',
        { field: 'maxRedemptions' },
      );
    }
    data.maxRedemptions = maxRedemptions;
  }
  if ('expiresAt' in body) {
    const raw = body['expiresAt'];
    if (raw === null || raw === '') {
      data.expiresAt = null;
    } else if (typeof raw === 'string') {
      const parsed = new Date(raw.trim());
      if (Number.isNaN(parsed.getTime())) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid expiry date.', { field: 'expiresAt' });
      }
      data.expiresAt = parsed;
    } else {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid expiry date.', { field: 'expiresAt' });
    }
  }
  if ('courseId' in body) {
    if (existing.discountType === 'WALLET_CREDIT_PIASTRES') {
      data.courseId = null;
    } else if (body['courseId'] === null || body['courseId'] === '') {
      data.courseId = null;
    } else if (typeof body['courseId'] === 'string') {
      data.courseId = body['courseId'].trim() || null;
    } else {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid courseId.', { field: 'courseId' });
    }
  }
  if (Object.keys(data).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'No valid fields provided for update.');
  }
  return data;
}
