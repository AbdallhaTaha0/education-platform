/**
 * ADMIN device management (playback-recovery improvements).
 *
 * Platform is API-only: it never queries DRM persistence. Durable audit trail
 * lives inside the existing append-only `AuditEvent` table:
 * - `DEVICE_RELEASE_REQUESTED`: recoverable intent written before crossing DRM.
 * - `DEVICE_RELEASE`: terminal outcome correlated to its intent.
 * - `DEVICE_RELEASE_REFUSED`: terminal outcome for ACTIVE/REVOKED refusals.
 */
export {
  DEVICE_RELEASE_INTENT_ACTION,
  DEVICE_RELEASE_OUTCOME_ACTION,
  DEVICE_RELEASE_REFUSED_ACTION,
  type DeviceView,
  type DeviceInspection,
  type ReleaseOutcome,
  type ReleaseEvidence,
  type SweepResult,
} from './shared.js';
export { inspectStudentDevices } from './inspect.js';
export {
  findPendingReleaseIntent,
  reconcilePendingReleaseAudits,
} from './audit-trail.js';
export { releaseStudentDevice } from './release.js';
