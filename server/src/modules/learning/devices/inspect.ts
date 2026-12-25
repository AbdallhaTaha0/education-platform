import type { PrismaClient } from '@prisma/client';
import type { DrmClient } from '../../catalog/drmClient.js';
import { LearningError } from '../errors.js';
import {
  assertStudentId,
  NO_DRM_MAX_CONCURRENT_SESSIONS,
  resolveStudentExternalId,
  type DeviceInspection,
} from './shared.js';

function mapInspectionError(err: unknown): never {
  const code = (err as { code?: string }).code;
  if (err instanceof LearningError) throw err;
  if (
    code === 'DRM_TIMEOUT' ||
    code === 'DRM_NETWORK' ||
    code === 'DRM_SERVER' ||
    code === 'DRM_UNKNOWN' ||
    code === 'DRM_MALFORMED' ||
    code === 'DRM_UNAUTHORIZED' ||
    code === 'DRM_NOT_FOUND' ||
    code === 'DRM_VALIDATION' ||
    code === 'DRM_CONFLICT'
  ) {
    throw new LearningError('DEVICE_INSPECTION_UNAVAILABLE');
  }
  throw new LearningError('DEVICE_INSPECTION_UNAVAILABLE');
}

export async function inspectStudentDevices(
  prisma: PrismaClient,
  drm: DrmClient | null,
  studentIdRaw: unknown,
): Promise<DeviceInspection> {
  const studentId = assertStudentId(studentIdRaw);
  const externalUserId = await resolveStudentExternalId(prisma, studentId);
  if (drm === null) {
    const now = new Date();
    const sessions = await prisma.playbackReference.findMany({
      where: {
        studentId,
        provider: 'NO_DRM',
        status: 'ACTIVE',
        sessionExpiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, createdAt: true, updatedAt: true },
    });
    return {
      studentId,
      maxDevices: NO_DRM_MAX_CONCURRENT_SESSIONS,
      activeCount: sessions.length,
      freeSlots: Math.max(0, NO_DRM_MAX_CONCURRENT_SESSIONS - sessions.length),
      truncated: false,
      unavailable: false,
      devices: sessions.map((s) => ({
        reference: s.id,
        status: 'ACTIVE',
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.updatedAt.toISOString(),
        activePlayback: false,
        releasable: true,
      })),
    };
  }
  let inspected;
  try {
    inspected = await drm.inspectUserDevices(externalUserId);
  } catch (err) {
    mapInspectionError(err);
  }
  const active = inspected.devices.filter((d) => d.status === 'ACTIVE');
  // Never invent a complete slot count from a truncated list.
  const truncated = inspected.truncated;
  return {
    studentId,
    maxDevices: inspected.maxDevices,
    activeCount: truncated ? null : active.length,
    freeSlots: truncated ? null : Math.max(0, inspected.maxDevices - active.length),
    truncated,
    unavailable: false,
    devices: inspected.devices.map((d) => ({
      reference: d.reference,
      status: d.status,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
      activePlayback: d.activePlayback,
      // REVOKED rows stay visible as banned and are never releasable here;
      // active playback cannot be released either.
      releasable: d.releasable && d.status === 'ACTIVE' && !d.activePlayback,
    })),
  };
}
