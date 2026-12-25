import type { PrismaClient } from '@prisma/client';
import { LearningError } from '../errors.js';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NO_DRM_MAX_CONCURRENT_SESSIONS = 1;

export const DEVICE_RELEASE_INTENT_ACTION = 'DEVICE_RELEASE_REQUESTED';
export const DEVICE_RELEASE_OUTCOME_ACTION = 'DEVICE_RELEASE';
export const DEVICE_RELEASE_REFUSED_ACTION = 'DEVICE_RELEASE_REFUSED';

export interface DeviceView {
  reference: string;
  status: string;
  createdAt: string;
  lastSeenAt: string;
  activePlayback: boolean;
  releasable: boolean;
}

export interface DeviceInspection {
  studentId: string;
  maxDevices: number;
  activeCount: number | null;
  freeSlots: number | null;
  truncated: boolean;
  unavailable: boolean;
  devices: DeviceView[];
}

export interface ReleaseOutcome {
  released: boolean;
  auditPending: boolean;
}

/** How the release was evidenced. Recorded in outcome metadata. */
export type ReleaseEvidence = 'direct' | 'idempotent-retry' | 'sweep';

export interface ReleaseIntent {
  id: string;
  actorUserId: string;
  createdAt: Date;
}

export interface SweepResult {
  reconciled: number;
  /** Pending intents actually observed in the scanned pages (never global). */
  pending: number;
  /** True only when all pending work fit in the observed batch. */
  complete: boolean;
}

export type Db = PrismaClient;

export function assertStudentId(value: unknown): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new LearningError('LESSON_NOT_FOUND');
  }
  return value;
}

export function assertDeviceReference(value: unknown): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new LearningError('VALIDATION_ERROR', 'Device reference is invalid.');
  }
  return value;
}

export async function resolveStudentExternalId(
  prisma: PrismaClient,
  studentId: string,
): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: studentId },
    select: { id: true, role: true },
  });
  if (user === null) throw new LearningError('LESSON_NOT_FOUND');
  if (user.role !== 'STUDENT') {
    throw new LearningError('VALIDATION_ERROR', 'Only STUDENT accounts have devices.');
  }
  // The platform user id is the opaque external user id used at session
  // creation; no client-supplied external id is ever trusted.
  return user.id;
}

/**
 * Serialize concurrent release work for one student across replicas by
 * locking that student's User row. The external HTTP call itself always runs
 * outside the lock; only the check-then-write audit transitions hold it.
 * Synthetic doubles without `$transaction` run unlocked (unit scope only).
 */
export async function withStudentLock<T>(
  prisma: Db,
  studentId: string,
  fn: (tx: Db) => Promise<T>,
): Promise<T> {
  const { withEntityLocks } = await import('../../../infra/locks-do.js');
  const transactional = prisma as Db & {
    $transaction?: (fn: (tx: Db) => Promise<T>) => Promise<T>;
  };
  return withEntityLocks([`playback:${studentId}`], () => {
    if (typeof transactional.$transaction !== 'function') {
      return fn(prisma);
    }
    return transactional.$transaction(async (tx) => fn(tx as Db));
  });
}

export function intentReferenceOf(row: { metadata: unknown }): string | null {
  const metadata = row.metadata as unknown;
  const ref =
    typeof metadata === 'object' && metadata !== null
      ? (metadata as Record<string, unknown>)['deviceReference']
      : null;
  return typeof ref === 'string' && UUID_RE.test(ref) ? ref : null;
}
