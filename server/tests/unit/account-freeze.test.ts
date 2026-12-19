import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { setStudentAccountStatus } from '../../src/modules/identity/profile.js';
import { login, type IdentityContext } from '../../src/modules/identity/service.js';
import { hashPassword } from '../../src/modules/identity/password.js';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const NOW = 1_760_000_000_000;

function makeMockCtx(targetRole: 'STUDENT' | 'ADMIN' = 'STUDENT') {
  const userState = {
    id: STUDENT_ID,
    role: targetRole,
    disabledAt: null as Date | null,
    disabledReason: null as string | null,
  };
  const activeSessions = [{ id: 'sess-1' }, { id: 'sess-2' }];
  const auditEvents: Array<Record<string, unknown>> = [];
  const tombstones: string[] = [];
  const authSessionUpdateMany = vi.fn().mockResolvedValue({ count: activeSessions.length });
  const refreshTokenUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
  const playbackReferenceUpdateMany = vi.fn().mockResolvedValue({ count: 1 });

  const tx = {
    user: {
      findUnique: vi.fn().mockImplementation(async () => ({ ...userState })),
      update: vi.fn().mockImplementation(async ({ data }: { data: { disabledAt: Date | null; disabledReason: string | null } }) => {
        userState.disabledAt = data.disabledAt;
        userState.disabledReason = data.disabledReason;
        return { id: userState.id, disabledAt: userState.disabledAt, disabledReason: userState.disabledReason };
      }),
    },
    authSession: {
      findMany: vi.fn().mockResolvedValue(activeSessions),
      updateMany: authSessionUpdateMany,
    },
    refreshToken: {
      updateMany: refreshTokenUpdateMany,
    },
    playbackReference: {
      updateMany: playbackReferenceUpdateMany,
    },
    auditEvent: {
      create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        auditEvents.push(data);
        return data;
      }),
    },
  };

  const prisma = {
    $transaction: vi.fn().mockImplementation(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  } as unknown as PrismaClient;

  const redis = {
    setTombstone: vi.fn().mockImplementation(async (sid: string) => {
      tombstones.push(sid);
    }),
  } as unknown as IdentityContext['redis'];

  const ctx: IdentityContext = {
    prisma,
    redis,
    clock: () => NOW,
    auth: {
      secret: 'a'.repeat(40),
      issuer: 'fayq-test',
      audience: 'fayq-test',
      cookieSecure: false,
      allowedOrigins: ['http://localhost:5173'],
      argon2: { memoryKb: 1024, timeCost: 1, parallelism: 1 },
    },
  };

  return {
    ctx,
    userState,
    auditEvents,
    tombstones,
    authSessionUpdateMany,
    refreshTokenUpdateMany,
    playbackReferenceUpdateMany,
  };
}

describe('admin student account freeze and re-enable', () => {
  it('freezes a student account, revokes all active sessions, terminates NO_DRM playback, sets tombstones, and audits', async () => {
    const {
      ctx,
      userState,
      auditEvents,
      tombstones,
      authSessionUpdateMany,
      refreshTokenUpdateMany,
      playbackReferenceUpdateMany,
    } = makeMockCtx('STUDENT');

    const frozen = await setStudentAccountStatus(ctx, ADMIN_ID, STUDENT_ID, {
      disabled: true,
      reason: '  Account sharing detected  ',
    });

    expect(frozen.student.id).toBe(STUDENT_ID);
    expect(frozen.student.disabledAt?.getTime()).toBe(NOW);
    expect(frozen.student.disabledReason).toBe('Account sharing detected');
    expect(frozen.revokedSessions).toBe(2);
    expect(userState.disabledAt?.getTime()).toBe(NOW);
    expect(authSessionUpdateMany).toHaveBeenCalledTimes(1);
    expect(refreshTokenUpdateMany).toHaveBeenCalledTimes(1);
    expect(playbackReferenceUpdateMany).toHaveBeenCalledTimes(1);
    expect(playbackReferenceUpdateMany).toHaveBeenCalledWith({
      where: { studentId: STUDENT_ID, provider: 'NO_DRM', status: 'ACTIVE' },
      data: {
        status: 'TERMINATED',
        terminationStatus: 'COMPLETED',
        pendingEndReason: null,
        nextTerminationAt: null,
        endedAt: new Date(NOW),
      },
    });
    expect(tombstones).toEqual(['sess-1', 'sess-2']);
    expect(auditEvents[0]).toMatchObject({
      actorUserId: ADMIN_ID,
      action: 'STUDENT_ACCOUNT_DISABLED',
      entityId: STUDENT_ID,
    });

    const enabled = await setStudentAccountStatus(ctx, ADMIN_ID, STUDENT_ID, { disabled: false });
    expect(enabled.student.disabledAt).toBeNull();
    expect(enabled.student.disabledReason).toBeNull();
    expect(enabled.revokedSessions).toBe(0);
    expect(playbackReferenceUpdateMany).toHaveBeenCalledTimes(1);
    expect(auditEvents[1]).toMatchObject({
      actorUserId: ADMIN_ID,
      action: 'STUDENT_ACCOUNT_ENABLED',
      entityId: STUDENT_ID,
    });
  });

  it('refuses to freeze an ADMIN account and rejects invalid payloads', async () => {
    const { ctx } = makeMockCtx('ADMIN');
    await expect(
      setStudentAccountStatus(ctx, ADMIN_ID, STUDENT_ID, { disabled: true }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    await expect(
      setStudentAccountStatus(ctx, ADMIN_ID, STUDENT_ID, { disabled: 'yes' }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    await expect(
      setStudentAccountStatus(ctx, ADMIN_ID, STUDENT_ID, { disabled: true, role: 'ADMIN' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('blocks login for a frozen student with 403 ACCOUNT_DISABLED', async () => {
    const argon2 = { memoryKb: 1024, timeCost: 1, parallelism: 1 };
    const passwordHash = await hashPassword('CorrectPass!1', argon2);
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: STUDENT_ID,
          email: 'frozen@example.com',
          phone: '+201012345678',
          displayName: 'Frozen Student',
          passwordHash,
          role: 'STUDENT',
          disabledAt: new Date(NOW),
          disabledReason: 'Suspended',
          mustChangePassword: false,
          legalConsentAt: new Date(NOW),
          createdAt: new Date(NOW),
          updatedAt: new Date(NOW),
        }),
      },
    } as unknown as PrismaClient;

    const ctx: IdentityContext = {
      prisma,
      redis: {} as IdentityContext['redis'],
      clock: () => NOW,
      auth: {
        secret: 'a'.repeat(40),
      issuer: 'fayq-test',
      audience: 'fayq-test',
        cookieSecure: false,
        allowedOrigins: ['http://localhost:5173'],
        argon2,
      },
    };

    await expect(
      login(ctx, { identifier: 'frozen@example.com', password: 'CorrectPass!1' }, 'csrf-token'),
    ).rejects.toMatchObject({ status: 403, code: 'ACCOUNT_DISABLED' });
  });
});
