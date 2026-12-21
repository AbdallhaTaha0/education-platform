import { normalizeHash } from '../../routes';
import { purchaseAfterLogin } from '../purchase/loginRedirect';

const SAFE_STUDENT_RETURN =
  /^#\/(?:dashboard|wallet|notifications|purchases|account(?:\/profile)?|practice|checkout(?:\/result)?|learn\/[^?#]+|package\/[^/?#]+|purchase\/[^/?#]+|assessment\/[^/?#]+)(?:\?[^#]*)?$/;

function isSafeStudentReturn(target: string): boolean {
  if (!target.startsWith('#/')) return false;
  if (target.startsWith('#/admin')) return false;
  return SAFE_STUDENT_RETURN.test(target);
}

/** Build a login hash that safely returns to the student's current route after sign-in. */
export function loginHashWithReturn(targetHash: string, expired = false): string {
  const params = new URLSearchParams();
  const normalized = normalizeHash(targetHash);
  if (isSafeStudentReturn(normalized)) {
    params.set('next', normalized);
  }
  if (expired) {
    params.set('reason', 'expired');
  }
  const qs = params.toString();
  return qs ? `#/login?${qs}` : '#/login';
}

/** Resolve the post-login destination, falling back to #/account for unsafe targets. */
export function afterLoginHash(loginHash: string): string {
  const rawNext = new URLSearchParams(loginHash.split('?')[1] ?? '').get('next');
  if (!rawNext) return '#/account';
  const next = normalizeHash(rawNext);
  if (/^#\/purchase\//.test(next)) return purchaseAfterLogin(`#/login?next=${encodeURIComponent(next)}`);
  return isSafeStudentReturn(next) ? next : '#/account';
}

/** True when the login screen was opened due to an expired session. */
export function isExpiredLoginReason(loginHash: string): boolean {
  return new URLSearchParams(loginHash.split('?')[1] ?? '').get('reason') === 'expired';
}
