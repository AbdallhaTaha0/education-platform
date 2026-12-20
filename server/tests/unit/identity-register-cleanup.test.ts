import type { PrismaClient } from '@prisma/client';
import type { PlatformCache as Redis } from '../../src/infra/cache.js';
import { describe, expect, it, vi } from 'vitest';
import { register, type IdentityContext } from '../../src/modules/identity/service.js';
import { mapUniqueViolation } from '../../src/modules/identity/store.js';

const auth = {
  secret: 'test-secret-that-is-long-enough-32',
  issuer: 'edu-platform-test',
  audience: 'edu-platform-test-web',
  allowedOrigins: ['http://localhost:8080'],
  cookieSecure: false,
  argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
  studentDataKeys: {
    encryption: Buffer.alloc(32, 1),
    index: Buffer.alloc(32, 2),
  },
};

const validBody = {
  firstName: 'Ahmed',
  lastName: 'Ali',
  email: 'ahmed@example.com',
  phone: '01012345678',
  password: 'Password123!',
  nationalId: '30101011234567',
  parentPhone: '01112345678',
  schoolYear: 'SECONDARY_1',
  governorate: 'CAIRO',
  schoolName: 'Test School',
};

function makeCtx(overrides: {
  userFindFirst?: ReturnType<typeof vi.fn>;
  profileFindUnique?: ReturnType<typeof vi.fn>;
  transaction?: ReturnType<typeof vi.fn>;
  userDeleteMany?: ReturnType<typeof vi.fn>;
}) {
  const userCreate = vi.fn((args: unknown) => args);
  const authSessionCreate = vi.fn((args: unknown) => args);
  const refreshTokenCreate = vi.fn((args: unknown) => args);
  const userDeleteMany = overrides.userDeleteMany ?? vi.fn().mockResolvedValue({ count: 1 });
  const transaction = overrides.transaction ?? vi.fn().mockResolvedValue([]);
  const prisma = {
    user: {
      findFirst: overrides.userFindFirst ?? vi.fn().mockResolvedValue(null),
      create: userCreate,
      deleteMany: userDeleteMany,
    },
    studentProfile: {
      findUnique: overrides.profileFindUnique ?? vi.fn().mockResolvedValue(null),
    },
    authSession: { create: authSessionCreate },
    refreshToken: { create: refreshTokenCreate },
    $transaction: transaction,
  } as unknown as PrismaClient;

  return {
    ctx: { prisma, redis: {} as Redis, auth } as IdentityContext,
    userCreate,
    userDeleteMany,
    transaction,
  };
}

describe('register conflict checks and D1 orphan cleanup', () => {
  it('rejects duplicate email, phone, and nationalId with unified non-enumerating REGISTRATION_CONFLICT before any insert', async () => {
    const emailCase = makeCtx({
      userFindFirst: vi.fn().mockResolvedValue({ email: 'ahmed@example.com', phone: '+201099999999' }),
    });
    await expect(register(emailCase.ctx, validBody, 'csrf-1')).rejects.toMatchObject({
      status: 409,
      code: 'REGISTRATION_CONFLICT',
    });
    expect(emailCase.userCreate).not.toHaveBeenCalled();

    const phoneCase = makeCtx({
      userFindFirst: vi.fn().mockResolvedValue({ email: 'other@example.com', phone: '+201012345678' }),
    });
    await expect(register(phoneCase.ctx, validBody, 'csrf-2')).rejects.toMatchObject({
      status: 409,
      code: 'REGISTRATION_CONFLICT',
    });
    expect(phoneCase.userCreate).not.toHaveBeenCalled();

    const nidCase = makeCtx({
      profileFindUnique: vi.fn().mockResolvedValue({ userId: 'existing-user-id' }),
    });
    await expect(register(nidCase.ctx, validBody, 'csrf-3')).rejects.toMatchObject({
      status: 409,
      code: 'REGISTRATION_CONFLICT',
    });
    expect(nidCase.userCreate).not.toHaveBeenCalled();
  });

  it('deletes the partially created userId when a non-atomic D1 transaction fails mid-write', async () => {
    let createdUserId = '';
    const userDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn().mockRejectedValue({
      code: 'P2002',
      message: 'D1_ERROR: UNIQUE constraint failed: StudentProfile.nationalIdFingerprint',
    });
    const { ctx, userCreate } = makeCtx({ transaction, userDeleteMany });
    userCreate.mockImplementation((args: unknown) => {
      createdUserId = (args as { data: { id: string } }).data.id;
      return args;
    });

    await expect(register(ctx, validBody, 'csrf-4')).rejects.toMatchObject({
      status: 409,
      code: 'REGISTRATION_CONFLICT',
    });
    expect(createdUserId).toBeTruthy();
    expect(userDeleteMany).toHaveBeenCalledWith({ where: { id: createdUserId } });
  });

  it('maps D1/SQLite unique constraint errors without meta.target array', () => {
    expect(
      mapUniqueViolation({
        code: 'P2002',
        message: 'UNIQUE constraint failed: StudentProfile.nationalIdFingerprint',
      }),
    ).toMatchObject({ status: 409, code: 'NATIONAL_ID_TAKEN' });
    expect(
      mapUniqueViolation({
        message: 'D1_ERROR: UNIQUE constraint failed: User.phone',
      }),
    ).toMatchObject({ status: 409, code: 'PHONE_TAKEN' });
    expect(
      mapUniqueViolation({
        code: 'P2002',
        meta: { target: 'User_email_key' },
      }),
    ).toMatchObject({ status: 409, code: 'EMAIL_TAKEN' });
  });
});
