import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  DEVICE_RELEASE_OUTCOME_ACTION,
  inspectStudentDevices,
  releaseStudentDevice,
} from '../../src/modules/learning/devices/service.js';

const STUDENT_ID = '00000000-0000-4000-8000-000000000011';
const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_A = '11111111-1111-4111-8111-111111111111';
const SESSION_B = '22222222-2222-4222-8222-222222222222';

function makePrismaDouble(opts: {
  role?: 'STUDENT' | 'ADMIN' | null;
  sessions?: Array<{ id: string; createdAt: Date; updatedAt: Date }>;
  updateCount?: number;
}) {
  const auditCreate = vi.fn().mockResolvedValue({ id: 'audit-1' });
  const findMany = vi.fn().mockResolvedValue(opts.sessions ?? []);
  const updateMany = vi.fn().mockResolvedValue({ count: opts.updateCount ?? 1 });
  const findUnique = vi.fn().mockResolvedValue(
    opts.role === null ? null : { id: STUDENT_ID, role: opts.role ?? 'STUDENT' },
  );
  const prisma = {
    user: { findUnique },
    playbackReference: { findMany, updateMany },
    auditEvent: { create: auditCreate },
  } as unknown as PrismaClient;
  return { prisma, findMany, updateMany, auditCreate };
}

describe('no-DRM device inspection & session release (drm === null)', () => {
  it('returns 0 active devices and 2 free slots when student has no live NO_DRM sessions', async () => {
    const { prisma, findMany } = makePrismaDouble({ sessions: [] });
    const result = await inspectStudentDevices(prisma, null, STUDENT_ID);
    expect(result).toEqual({
      studentId: STUDENT_ID,
      maxDevices: 2,
      activeCount: 0,
      freeSlots: 2,
      truncated: false,
      unavailable: false,
      devices: [],
    });
    expect(findMany).toHaveBeenCalledOnce();
    const arg = findMany.mock.calls[0]?.[0];
    expect(arg.where.studentId).toBe(STUDENT_ID);
    expect(arg.where.provider).toBe('NO_DRM');
    expect(arg.where.status).toBe('ACTIVE');
    expect(arg.where.sessionExpiresAt.gt).toBeInstanceOf(Date);
  });

  it('maps active NO_DRM sessions to releasable DeviceView entries and clamps freeSlots at 0', async () => {
    const t1 = new Date('2026-12-06T01:00:00.000Z');
    const t2 = new Date('2026-12-06T01:15:00.000Z');
    const { prisma } = makePrismaDouble({
      sessions: [
        { id: SESSION_A, createdAt: t1, updatedAt: t1 },
        { id: SESSION_B, createdAt: t2, updatedAt: t2 },
      ],
    });
    const result = await inspectStudentDevices(prisma, null, STUDENT_ID);
    expect(result.maxDevices).toBe(2);
    expect(result.activeCount).toBe(2);
    expect(result.freeSlots).toBe(0);
    expect(result.unavailable).toBe(false);
    expect(result.devices).toEqual([
      {
        reference: SESSION_A,
        status: 'ACTIVE',
        createdAt: t1.toISOString(),
        lastSeenAt: t1.toISOString(),
        activePlayback: false,
        releasable: true,
      },
      {
        reference: SESSION_B,
        status: 'ACTIVE',
        createdAt: t2.toISOString(),
        lastSeenAt: t2.toISOString(),
        activePlayback: false,
        releasable: true,
      },
    ]);
  });

  it('rejects non-STUDENT accounts and malformed student UUIDs', async () => {
    const { prisma: adminPrisma } = makePrismaDouble({ role: 'ADMIN' });
    await expect(inspectStudentDevices(adminPrisma, null, STUDENT_ID)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(inspectStudentDevices(adminPrisma, null, 'not-a-uuid')).rejects.toMatchObject({
      code: 'LESSON_NOT_FOUND',
    });
  });

  it('terminates an active NO_DRM session and writes DEVICE_RELEASE audit event', async () => {
    const { prisma, updateMany, auditCreate } = makePrismaDouble({ updateCount: 1 });
    const nowMs = Date.parse('2026-12-06T02:00:00.000Z');
    const outcome = await releaseStudentDevice(prisma, null, ADMIN_ID, STUDENT_ID, SESSION_A, nowMs);
    expect(outcome).toEqual({ released: true, auditPending: false });
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: SESSION_A,
        studentId: STUDENT_ID,
        provider: 'NO_DRM',
        status: 'ACTIVE',
      },
      data: {
        status: 'TERMINATED',
        terminationStatus: 'COMPLETED',
        pendingEndReason: null,
        nextTerminationAt: null,
        endedAt: new Date(nowMs),
      },
    });
    expect(auditCreate).toHaveBeenCalledOnce();
    expect(auditCreate.mock.calls[0]?.[0].data).toMatchObject({
      actorUserId: ADMIN_ID,
      action: DEVICE_RELEASE_OUTCOME_ACTION,
      entityType: 'User',
      entityId: STUDENT_ID,
      metadata: { deviceReference: SESSION_A, evidence: 'no-drm-session' },
    });
  });

  it('returns released:false idempotently without writing duplicate audit events when session already ended', async () => {
    const { prisma, auditCreate } = makePrismaDouble({ updateCount: 0 });
    const outcome = await releaseStudentDevice(
      prisma,
      null,
      ADMIN_ID,
      STUDENT_ID,
      SESSION_A,
      Date.now(),
    );
    expect(outcome).toEqual({ released: false, auditPending: false });
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('rejects invalid device reference UUIDs before touching persistence', async () => {
    const { prisma, updateMany } = makePrismaDouble({ updateCount: 1 });
    await expect(
      releaseStudentDevice(prisma, null, ADMIN_ID, STUDENT_ID, 'bad-ref', Date.now()),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(updateMany).not.toHaveBeenCalled();
  });
});
