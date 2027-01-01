import type { RateLimiterLike } from './cache.js';

export type NativeRateLimitBinding =
  | 'RL_LOGIN'
  | 'RL_REFRESH'
  | 'RL_PUBLIC'
  | 'RL_PLAYBACK'
  | 'RL_HEARTBEAT'
  | 'RL_MATERIALS';

export type RateLimitScopePolicy =
  | {
      backing: 'native';
      binding: NativeRateLimitBinding;
      limit: number;
      windowSec: number;
    }
  | {
      backing: 'durable_object';
      reason: string;
    };

/**
 * Authoritative classification for every rate-limit scope used in `server/src/`.
 *
 * Native Cloudflare `[[ratelimits]]` bindings only support fixed 60-second
 * windows keyed by IP, so only exact 60s IP-keyed scopes route natively.
 * Long-window, per-account, or distinct-limit scopes remain on
 * `MutexDurableObject` intentionally to avoid silently loosening or tightening
 * security limits.
 */
export const RATE_LIMIT_SCOPE_CLASSIFICATION: Readonly<Record<string, RateLimitScopePolicy>> = {
  // Exact native bindings (match wrangler.toml [[ratelimits]] limits & 60s period)
  login: { backing: 'native', binding: 'RL_LOGIN', limit: 10, windowSec: 60 },
  refresh: { backing: 'native', binding: 'RL_REFRESH', limit: 30, windowSec: 60 },
  'auth-logout': { backing: 'native', binding: 'RL_REFRESH', limit: 30, windowSec: 60 },
  'learning-progress': { backing: 'native', binding: 'RL_PLAYBACK', limit: 600, windowSec: 60 },
  'learning-view-heartbeat': { backing: 'native', binding: 'RL_HEARTBEAT', limit: 120, windowSec: 60 },
  'materials-read': { backing: 'native', binding: 'RL_MATERIALS', limit: 300, windowSec: 60 },
  'preview-video': { backing: 'native', binding: 'RL_PUBLIC', limit: 60, windowSec: 60 },
  'auth-csrf': { backing: 'native', binding: 'RL_PUBLIC', limit: 60, windowSec: 60 },
  'notifications-ws': { backing: 'native', binding: 'RL_PUBLIC', limit: 60, windowSec: 60 },
  'admin-student-profile-read': { backing: 'native', binding: 'RL_PUBLIC', limit: 60, windowSec: 60 },
  'preview-meta': { backing: 'native', binding: 'RL_PUBLIC', limit: 60, windowSec: 60 },
  'support-contact-read': { backing: 'native', binding: 'RL_PUBLIC', limit: 60, windowSec: 60 },
  'exams-public-read': { backing: 'native', binding: 'RL_PUBLIC', limit: 60, windowSec: 60 },

  // Intentional Durable Object scopes (non-60s windows, per-account keys, or non-matching limits)
  'admin-ops-write': {
    backing: 'durable_object',
    reason: 'Admin operational write quota isolated from public RL_PUBLIC traffic.',
  },
  'admin-export-csv': {
    backing: 'durable_object',
    reason: 'Admin CSV export quota (20/60s) isolated from public RL_PUBLIC traffic.',
  },
  'admin-user-status': {
    backing: 'durable_object',
    reason: 'Privileged admin account status toggle isolated from RL_LOGIN traffic.',
  },
  'admin-user-permissions': {
    backing: 'durable_object',
    reason: 'Privileged admin role/permission update isolated from RL_LOGIN traffic.',
  },
  'admin-user-password-reset': {
    backing: 'durable_object',
    reason: 'Privileged sub-admin password reset isolated from RL_LOGIN traffic.',
  },
  'admin-session-revoke': {
    backing: 'durable_object',
    reason: 'Privileged admin session revocation isolated from RL_LOGIN traffic.',
  },
  'admin-student-wallet-read': {
    backing: 'durable_object',
    reason: 'Admin read-only student wallet inspection isolated from public RL_PUBLIC traffic.',
  },
  'support-contact-write': {
    backing: 'durable_object',
    reason: 'Distinct 20/60s admin mutation limit; no matching native binding.',
  },
  'notifications-write': {
    backing: 'durable_object',
    reason: 'Distinct 120/60s user inbox write limit kept isolated from RL_HEARTBEAT.',
  },
  'assessment-draft': {
    backing: 'durable_object',
    reason: 'Student assessment draft write quota isolated from public RL_PUBLIC traffic.',
  },
  'assessment-submit': {
    backing: 'durable_object',
    reason: 'Distinct 20/60s student submission limit; no matching native binding.',
  },
  'admin-assessment-write': {
    backing: 'durable_object',
    reason: 'Admin assessment write quota isolated from public RL_PUBLIC traffic.',
  },
  'exam-purchase': {
    backing: 'durable_object',
    reason: 'Distinct 15/60s exam wallet purchase quota isolated from public RL_PUBLIC traffic.',
  },
  'exam-start': {
    backing: 'durable_object',
    reason: 'Distinct 20/60s exam start/resume quota isolated from public RL_PUBLIC traffic.',
  },
  'exam-draft': {
    backing: 'durable_object',
    reason: 'Distinct 90/60s exam draft autosave quota isolated from RL_HEARTBEAT.',
  },
  'exam-submit': {
    backing: 'durable_object',
    reason: 'Distinct 20/60s exam submit quota isolated from public RL_PUBLIC traffic.',
  },
  'admin-exam-write': {
    backing: 'durable_object',
    reason: 'Admin comprehensive exam write quota isolated from public RL_PUBLIC traffic.',
  },
  'learning-playback-end': {
    backing: 'durable_object',
    reason: 'Distinct 120/60s playback-end write limit kept isolated from RL_HEARTBEAT.',
  },
  'google-oauth': {
    backing: 'durable_object',
    reason: 'Uses a 300s window (30/300s); mapping to 60/60s RL_PUBLIC would silently loosen the limit.',
  },
  register: {
    backing: 'durable_object',
    reason: 'Non-matching registration spec; kept exact on MutexDurableObject.',
  },
  'password-reset-request': {
    backing: 'durable_object',
    reason: 'Password recovery uses a longer security window than 60s.',
  },
  'password-reset-confirm': {
    backing: 'durable_object',
    reason: 'Password recovery confirmation uses a longer security window than 60s.',
  },
  'password-reset-id': {
    backing: 'durable_object',
    reason: 'Keyed by hashed email/phone identifier with a long window.',
  },
  'password-reset-user': {
    backing: 'durable_object',
    reason: 'Keyed by hashed userId with a long window.',
  },
  'admin-password-reset': {
    backing: 'durable_object',
    reason: 'Privileged admin password reset uses a strict long window.',
  },
  'admin-password-reset:actor': {
    backing: 'durable_object',
    reason: 'Keyed per adminUserId (10/hour).',
  },
  'admin-student-anonymize': {
    backing: 'durable_object',
    reason: 'Destructive admin student anonymization uses a strict long window.',
  },
  'admin-student-anonymize:actor': {
    backing: 'durable_object',
    reason: 'Keyed per adminUserId (10/hour).',
  },
  'login:id': {
    backing: 'durable_object',
    reason: 'Keyed by normalized identifier hash with a 900s window.',
  },
  'profile-password-change': {
    backing: 'durable_object',
    reason: 'Keyed by hashed userId with a 900s window (15/900s).',
  },
  'auth-logout-all': {
    backing: 'durable_object',
    reason: 'Distinct 15/60s limit; no matching native binding.',
  },
  'auth-accept-legal': {
    backing: 'durable_object',
    reason: 'Distinct 20/60s limit; no matching native binding.',
  },
  'profile-edit': {
    backing: 'durable_object',
    reason: 'Reuses LOGIN_LIMIT; kept isolated from RL_LOGIN so profile edits do not consume login quota.',
  },
  'student-profile-edit': {
    backing: 'durable_object',
    reason: 'Reuses LOGIN_LIMIT; kept isolated from RL_LOGIN so profile edits do not consume login quota.',
  },
  'admin-student-profile-edit': {
    backing: 'durable_object',
    reason: 'Reuses LOGIN_LIMIT; kept isolated from RL_LOGIN so admin edits do not consume login quota.',
  },
  'admin-student-status': {
    backing: 'durable_object',
    reason: 'Reuses LOGIN_LIMIT; kept isolated from RL_LOGIN so status toggles do not consume login quota.',
  },
  'admin-create': {
    backing: 'durable_object',
    reason: 'Low-volume privileged admin creation with distinct limit.',
  },
  'learning-playback': {
    backing: 'durable_object',
    reason: 'Distinct playback-start limit; does not match 600/60s RL_PLAYBACK.',
  },
  'learning-renew': {
    backing: 'durable_object',
    reason: 'Distinct playback-renewal limit; does not match 600/60s RL_PLAYBACK.',
  },
  'learning-sessions': {
    backing: 'durable_object',
    reason: 'Distinct session-list limit; does not match 600/60s RL_PLAYBACK.',
  },
  'learning-view-start': {
    backing: 'durable_object',
    reason: 'Distinct view-start limit; does not match 120/60s RL_HEARTBEAT.',
  },
  'learning-admin-devices-read': {
    backing: 'durable_object',
    reason: 'Admin device inspection uses a distinct limit.',
  },
  'learning-admin-devices-release': {
    backing: 'durable_object',
    reason: 'Admin device release mutation uses a distinct limit.',
  },
  'materials-write': {
    backing: 'durable_object',
    reason: 'Distinct 30/60s limit; kept isolated from RL_REFRESH.',
  },
  'catalog-create': {
    backing: 'durable_object',
    reason: 'Low-volume admin catalog creation with distinct limit.',
  },
  'essay-image-upload': {
    backing: 'durable_object',
    reason: 'Distinct 30/60s upload limit; kept isolated from RL_REFRESH.',
  },
  'parent-reports-generate': {
    backing: 'durable_object',
    reason: 'Distinct 30/60s report-generation limit; kept isolated from RL_REFRESH.',
  },
  'coupon-preview': {
    backing: 'durable_object',
    reason: 'Distinct 15/60s limit; no matching native binding.',
  },
  'coupon-redeem-wallet': {
    backing: 'durable_object',
    reason: 'Long 600s window (5/600s); cannot be expressed with 60s native bindings.',
  },
  'payment-qr-write': {
    backing: 'durable_object',
    reason: 'Distinct 20/60s limit; no matching native binding.',
  },
  'admin-payment-settings': {
    backing: 'durable_object',
    reason: 'Distinct 30/60s limit; kept isolated from RL_REFRESH.',
  },
  'wallet-recharge-review': {
    backing: 'durable_object',
    reason: 'Distinct 30/60s limit; kept isolated from RL_REFRESH.',
  },
  'wallet-proof-cleanup': {
    backing: 'durable_object',
    reason: 'Long 300s window (5/300s); cannot be expressed with 60s native bindings.',
  },
  'wallet-package-purchase': {
    backing: 'durable_object',
    reason: 'Distinct 20/60s limit; no matching native binding.',
  },
  'wallet-reconcile': {
    backing: 'durable_object',
    reason: 'Student wallet reconcile DO-locked ledger scan (15/60s) isolated from public RL_PUBLIC traffic.',
  },
  'wallet-recharge-submit': {
    backing: 'durable_object',
    reason: 'Distinct 10/60s limit; kept isolated from RL_LOGIN.',
  },
  'wallet-purchase': {
    backing: 'durable_object',
    reason: 'Distinct 20/60s limit; no matching native binding.',
  },
  'parent-report-public': {
    backing: 'durable_object',
    reason: 'Public token-based parent progress link read (30/60s) isolated from RL_PUBLIC.',
  },
  'lesson-notes': {
    backing: 'durable_object',
    reason: 'Student synced lesson notes write limit (60/60s) per user.',
  },
  'referral-claim': {
    backing: 'durable_object',
    reason: 'Student referral claim abuse guard (10/60s) isolated from RL_LOGIN.',
  },
  'admin-wallet-adjust': {
    backing: 'durable_object',
    reason: 'Admin wallet credit/debit adjustment limit (30/60s) kept isolated from RL_REFRESH.',
  },
};

export function resolveRateLimiterForScope(
  scope: string,
  env: Partial<Record<NativeRateLimitBinding, RateLimiterLike>> | undefined,
): RateLimiterLike | undefined {
  if (!env) return undefined;
  const policy = RATE_LIMIT_SCOPE_CLASSIFICATION[scope];
  if (!policy || policy.backing !== 'native') return undefined;
  return env[policy.binding];
}
