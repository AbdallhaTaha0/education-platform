import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { InMemoryCache } from '../../src/infra/cache.js';
import { getLogger } from '../../src/logger.js';
import { auditBestEffort } from '../../src/modules/catalog/audit.js';
import {
  buildGoogleAuthStart,
  completeGoogleCallback,
  readGoogleStateIntent,
  readVerifiedGoogleEmail,
} from '../../src/modules/identity/google-oauth.js';
import { hashPassword } from '../../src/modules/identity/password.js';
import { anonymizeStudent } from '../../src/modules/identity/profile.js';
import { login, type IdentityContext } from '../../src/modules/identity/service.js';

describe('D-004 Security Hardening unit checks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('RISK-11: auditBestEffort logs structured audit_write_failed when audit insert throws', async () => {
    const errorSpy = vi.spyOn(getLogger(), 'error').mockImplementation(() => undefined as never);
    const dbErr = new Error('D1_ERROR: database is locked');
    const prisma = {
      auditEvent: {
        create: vi.fn().mockRejectedValue(dbErr),
      },
    } as unknown as PrismaClient;

    await expect(
      auditBestEffort(prisma, {
        actorUserId: 'admin-1',
        action: 'PAYMENT_SETTINGS_UPDATED',
        entityType: 'PaymentSetting',
        entityId: 'INSTAPAY',
        metadata: { enabled: true },
      }),
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(
      {
        err: dbErr,
        action: 'PAYMENT_SETTINGS_UPDATED',
        entityType: 'PaymentSetting',
        entityId: 'INSTAPAY',
      },
      'audit_write_failed',
    );
  });

  it('RISK-03: login transparently upgrades legacy unpeppered PBKDF2 hash via conditional CAS', async () => {
    const pepper = 'unit-test-pepper-secret-at-least-32-chars';
    const legacyHash = await hashPassword('CorrectPass123!', {
      memoryKb: 1024,
      timeCost: 1,
      parallelism: 1,
      iterations: 1000,
    });
    expect(legacyHash.startsWith('$pbkdf2-sha256$')).toBe(true);

    let storedHash = legacyHash;
    const user = {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'student@example.com',
      phone: '+201012345678',
      displayName: 'Test Student',
      passwordHash: legacyHash,
      mustChangePassword: false,
      passwordChangedAt: null,
      legalConsentAt: new Date(),
      disabledAt: null,
      disabledReason: null,
      role: 'STUDENT' as const,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const userUpdateMany = vi.fn(
      async ({
        where,
        data,
      }: {
        where: { id: string; passwordHash: string; disabledAt: null };
        data: { passwordHash: string };
      }) => {
        if (where.passwordHash !== storedHash) return { count: 0 };
        storedHash = data.passwordHash;
        return { count: 1 };
      },
    );
    const tx = {
      user: {
        findUnique: vi.fn(async () => ({ passwordHash: storedHash })),
      },
      authSession: {
        create: vi.fn(async ({ data }: { data: unknown }) => data),
        findMany: vi.fn(async () => []),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      refreshToken: {
        create: vi.fn(async ({ data }: { data: unknown }) => data),
      },
    };
    const prisma = {
      user: {
        findUnique: vi.fn(async () => user),
        updateMany: userUpdateMany,
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const ctx: IdentityContext = {
      prisma,
      redis: new InMemoryCache(),
      auth: {
        secret: 'test-secret-that-is-at-least-32-chars-long',
        issuer: 'edu-test',
        audience: 'edu-web',
        allowedOrigins: ['https://fayqedu.com'],
        cookieSecure: true,
        argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1, iterations: 1000, pepper },
      },
    };

    const result = await login(ctx, { identifier: user.email, password: 'CorrectPass123!' }, 'csrf');
    expect(result.user.id).toBe(user.id);
    expect(userUpdateMany).toHaveBeenCalledWith({
      where: { id: user.id, passwordHash: legacyHash, disabledAt: null },
      data: { passwordHash: expect.stringMatching(/^\$pbkdf2-sha256-p1\$/) },
    });
    expect(storedHash.startsWith('$pbkdf2-sha256-p1$')).toBe(true);
  });

  it('RISK-03 CAS race: concurrent password change prevents rehash overwrite and rejects session with 401 INVALID_CREDENTIALS', async () => {
    const pepper = 'unit-test-pepper-secret-at-least-32-chars';
    const legacyHash = await hashPassword('OldPass123!', {
      memoryKb: 1024,
      timeCost: 1,
      parallelism: 1,
      iterations: 1000,
    });
    const concurrentResetHash = await hashPassword('AdminResetPass123!', {
      memoryKb: 1024,
      timeCost: 1,
      parallelism: 1,
      iterations: 1000,
      pepper,
    });

    // Simulate a concurrent password reset updating DB between findUnique and updateMany.
    let dbPasswordHash = legacyHash;
    const user = {
      id: '11111111-1111-4111-8111-111111111112',
      email: 'race@example.com',
      phone: '+201012345679',
      displayName: 'Race Student',
      passwordHash: legacyHash,
      mustChangePassword: false,
      passwordChangedAt: null,
      legalConsentAt: new Date(),
      disabledAt: null,
      disabledReason: null,
      role: 'STUDENT' as const,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const userUpdateMany = vi.fn(
      async ({ where }: { where: { id: string; passwordHash: string; disabledAt: null } }) => {
        // Concurrent reset happened right before the CAS update.
        dbPasswordHash = concurrentResetHash;
        return { count: where.passwordHash === dbPasswordHash ? 1 : 0 };
      },
    );
    const tx = {
      user: {
        findUnique: vi.fn(async () => ({ passwordHash: dbPasswordHash })),
      },
      authSession: {
        create: vi.fn(async ({ data }: { data: unknown }) => data),
        findMany: vi.fn(async () => []),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      refreshToken: {
        create: vi.fn(async ({ data }: { data: unknown }) => data),
      },
    };
    const prisma = {
      user: {
        findUnique: vi.fn(async () => user),
        updateMany: userUpdateMany,
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const ctx: IdentityContext = {
      prisma,
      redis: new InMemoryCache(),
      auth: {
        secret: 'test-secret-that-is-at-least-32-chars-long',
        issuer: 'edu-test',
        audience: 'edu-web',
        allowedOrigins: ['https://fayqedu.com'],
        cookieSecure: true,
        argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1, iterations: 1000, pepper },
      },
    };

    await expect(
      login(ctx, { identifier: user.email, password: 'OldPass123!' }, 'csrf'),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(dbPasswordHash).toBe(concurrentResetHash);
    expect(tx.authSession.create).not.toHaveBeenCalled();
  });

  it('RISK-05: anonymizeStudent persists DELETE markers before scrubbing, survives mid-flight crash on retry, and writes entityType=User', async () => {
    const warnSpy = vi.spyOn(getLogger(), 'warn').mockImplementation(() => undefined as never);
    const adminId = '22222222-2222-4222-8222-222222222222';
    const studentId = '33333333-3333-4333-8333-333333333333';
    const assessmentId = '44444444-4444-4444-8444-444444444444';
    const fileId = '55555555-5555-4555-8555-555555555555';
    const essayKey = `essay-answers/${studentId}/${assessmentId}/${fileId}.jpg`;
    const proofKey = `recharge-proofs/req-1`;

    const argon2 = { memoryKb: 1024, timeCost: 1, parallelism: 1, iterations: 1000 };
    const adminHash = await hashPassword('AdminPass123!', argon2);

    const studentState: {
      email: string;
      disabledAt: Date | null;
      disabledReason: string | null;
    } = {
      email: 'real@example.com',
      disabledAt: null,
      disabledReason: null,
    };

    const callOrder: string[] = [];
    let failProfileOnce = true;
    const materialUpsert = vi.fn(async ({ create }: { create: { storageKey: string; state: string } }) => {
      callOrder.push(`materialUpsert:${create.storageKey}:${create.state}`);
      return create;
    });
    const proofUpdateMany = vi.fn(async () => {
      callOrder.push('proofClear');
      return { count: 1 };
    });
    const passwordResetUpdateMany = vi.fn(async () => ({ count: 1 }));
    const auditCreate = vi.fn(async () => {
      callOrder.push('auditCreate');
      return {};
    });

    const tx = {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === adminId
            ? { id: adminId, role: 'ADMIN', passwordHash: adminHash }
            : { id: studentId, role: 'STUDENT', ...studentState },
        ),
        update: vi.fn(
          async ({
            data,
          }: {
            data: { email?: string; disabledAt?: Date; disabledReason?: string };
          }) => {
            if (data.disabledAt !== undefined) studentState.disabledAt = data.disabledAt;
            if (data.email !== undefined) studentState.email = data.email;
            if (data.disabledReason !== undefined) studentState.disabledReason = data.disabledReason;
            callOrder.push(data.disabledReason === 'anonymized' ? 'userTerminalScrub' : 'userFreeze');
            return {};
          },
        ),
      },
      studentProfile: {
        updateMany: vi.fn(async () => {
          if (failProfileOnce) {
            failProfileOnce = false;
            throw new Error('simulated transient D1 failure mid-flight');
          }
          callOrder.push('profileScrub');
          return { count: 1 };
        }),
      },
      subscription: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      authSession: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      passwordResetToken: { updateMany: passwordResetUpdateMany },
      playbackReference: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      rechargeProof: {
        findMany: vi.fn().mockResolvedValue([{ requestId: 'req-1', storageKey: proofKey }]),
        updateMany: proofUpdateMany,
      },
      rechargeRequest: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      assessmentSubmission: {
        findMany: vi.fn().mockResolvedValue([{ answers: [{ image: { storageKey: essayKey } }] }]),
      },
      materialObject: {
        findMany: vi.fn().mockResolvedValue([]),
        upsert: materialUpsert,
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      auditEvent: { create: auditCreate },
    };
    const prisma = {
      ...tx,
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaClient;

    const ctx: IdentityContext = {
      prisma,
      redis: new InMemoryCache(),
      storage: {
        deleteObject: vi.fn().mockRejectedValue(new Error('R2 temporary timeout')),
      } as unknown as IdentityContext['storage'],
      auth: {
        secret: 'test-secret-that-is-at-least-32-chars-long',
        issuer: 'edu-test',
        audience: 'edu-web',
        allowedOrigins: ['https://fayqedu.com'],
        cookieSecure: true,
        argon2,
      },
    };

    // Short reason rejected with 400
    await expect(
      anonymizeStudent(ctx, adminId, studentId, { adminPassword: 'AdminPass123!', reason: 'no' }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    // Unknown field rejected with 400
    await expect(
      anonymizeStudent(ctx, adminId, studentId, {
        adminPassword: 'AdminPass123!',
        reason: 'Valid reason',
        extra: true,
      }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_FIELD' });

    // First attempt crashes mid-flight after freezing User and upserting DELETE markers,
    // BEFORE terminal anonymized marker is written — account is frozen, NOT marked anonymized yet.
    await expect(
      anonymizeStudent(ctx, adminId, studentId, {
        adminPassword: 'AdminPass123!',
        reason: 'Privacy deletion request',
      }),
    ).rejects.toThrow('simulated transient D1 failure mid-flight');
    expect(studentState.disabledAt).not.toBeNull();
    expect(studentState.disabledReason).toBeNull();
    expect(studentState.email).toBe('real@example.com');

    // Retry succeeds cleanly without false 409 STUDENT_ALREADY_ANONYMIZED
    callOrder.length = 0;
    const out = await anonymizeStudent(ctx, adminId, studentId, {
      adminPassword: 'AdminPass123!',
      reason: 'Privacy deletion request',
    });
    expect(out.deletedProofCount).toBe(1);
    expect(out.deletedEssayImageCount).toBe(1);
    expect(warnSpy).toHaveBeenCalled();

    // Verify DELETE markers were persisted BEFORE proof rows were cleared, and terminal user scrub came last.
    expect(callOrder.indexOf(`materialUpsert:${proofKey}:DELETE`)).toBeLessThan(
      callOrder.indexOf('proofClear'),
    );
    expect(callOrder.indexOf(`materialUpsert:${essayKey}:DELETE`)).toBeLessThan(
      callOrder.indexOf('proofClear'),
    );
    expect(callOrder.indexOf('profileScrub')).toBeLessThan(callOrder.indexOf('userTerminalScrub'));
    expect(callOrder.indexOf('userTerminalScrub')).toBeLessThan(callOrder.indexOf('auditCreate'));

    // PasswordResetToken requestedIp scrubbed
    expect(passwordResetUpdateMany).toHaveBeenCalledWith({
      where: { userId: studentId, requestedIp: { not: null } },
      data: { requestedIp: null },
    });

    // AuditEvent uses entityType: 'User'
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: adminId,
        action: 'STUDENT_ANONYMIZED',
        entityType: 'User',
        entityId: studentId,
      }),
    });
  });

  it('RISK-12 Minor 3: Google OAuth cookies survive JWT secret rotation via previousSecret fallback', async () => {
    const oauth = { clientId: 'cid', clientSecret: 'csec' };
    const oldSecret = 'old-google-oauth-secret-at-least-32-chars';
    const newSecret = 'new-google-oauth-secret-at-least-32-chars';
    const oldCfg = { secret: oldSecret, issuer: 'edu-test', audience: 'edu-web' };
    const rotatedCfg = {
      secret: newSecret,
      previousSecret: oldSecret,
      issuer: 'edu-test',
      audience: 'edu-web',
    };

    const start = buildGoogleAuthStart(oauth, oldCfg, { secure: true }, 'https://fayq.example', 'login');
    const stateCookie = start.cookie.split(';')[0]!;
    const state = new URL(start.redirectUrl).searchParams.get('state')!;

    // Intent cookie minted under oldSecret is readable after rotation.
    expect(readGoogleStateIntent(rotatedCfg, stateCookie)).toBe('login');

    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ email: 'student@gmail.com', email_verified: true }), {
          status: 200,
        }),
      );

    // Callback completes with state cookie signed under oldSecret, minting verified cookie under newSecret.
    const done = await completeGoogleCallback(
      oauth,
      rotatedCfg,
      { secure: true },
      { code: 'abc', state },
      stateCookie,
      fakeFetch as unknown as typeof fetch,
    );
    expect(done.email).toBe('student@gmail.com');
    expect(done.intent).toBe('login');

    const verifiedCookie = done.cookies.find((c) => c.startsWith('edu_google_verified_email='))!.split(';')[0]!;
    // Verified cookie minted under newSecret verifies under newSecret AND after another rotation where newSecret becomes previousSecret.
    expect(readVerifiedGoogleEmail(rotatedCfg, verifiedCookie)).toBe('student@gmail.com');
    expect(
      readVerifiedGoogleEmail(
        {
          secret: 'third-secret-that-is-also-at-least-32-chars',
          previousSecret: newSecret,
          issuer: 'edu-test',
          audience: 'edu-web',
        },
        verifiedCookie,
      ),
    ).toBe('student@gmail.com');
  });
});
