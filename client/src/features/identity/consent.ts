const CONSENT_COOKIE_NAME = 'fayq_legal_consent';
export const CONSENT_VERSION = 'v1';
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
}

export function clearLegalConsentCookie(): void {
  if (typeof document === 'undefined') return;
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:';
  document.cookie = `${CONSENT_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secure ? '; Secure' : ''}`;
}
