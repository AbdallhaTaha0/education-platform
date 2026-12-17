const CONSENT_COOKIE_NAME = 'fayq_legal_consent';
export const CONSENT_VERSION = 'v1';
const CONSENT_PENDING_KEY = 'fayq_consent_pending';
const ONE_YEAR_SECONDS = 31536000;

export function hasConsentCookie(cookieString: string): boolean {
  return cookieString
    .split(';')
    .some((part) => part.trim() === `${CONSENT_COOKIE_NAME}=${CONSENT_VERSION}`);
}

export function formatConsentCookie(secure: boolean): string {
  return `${CONSENT_COOKIE_NAME}=${CONSENT_VERSION}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function saveLegalConsentCookie(): void {
  if (typeof document === 'undefined') return;
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:';
  document.cookie = formatConsentCookie(secure);
  try {
    window.sessionStorage.removeItem(CONSENT_PENDING_KEY);
  } catch {
    // Ignore restricted storage contexts.
  }
}

export function markPostSignupConsentPending(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CONSENT_PENDING_KEY, CONSENT_VERSION);
  } catch {
    // Ignore restricted storage contexts.
  }
}

export function isPostSignupConsentPending(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (hasConsentCookie(document.cookie)) return false;
  try {
    return window.sessionStorage.getItem(CONSENT_PENDING_KEY) === CONSENT_VERSION;
  } catch {
    return false;
  }
}
