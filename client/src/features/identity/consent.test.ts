import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION, formatConsentCookie, hasConsentCookie } from './consent';

describe('legal consent cookie helpers', () => {
  it('formats persistent SameSite=Lax consent cookies with optional Secure flag', () => {
    expect(formatConsentCookie(false)).toBe(
      `fayq_legal_consent=${CONSENT_VERSION}; Path=/; Max-Age=31536000; SameSite=Lax`,
    );
    expect(formatConsentCookie(true)).toBe(
      `fayq_legal_consent=${CONSENT_VERSION}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
    );
  });

  it('detects the current consent cookie version accurately', () => {
    expect(hasConsentCookie('')).toBe(false);
    expect(hasConsentCookie('other=1; fayq_legal_consent=v0')).toBe(false);
    expect(hasConsentCookie(`other=1; fayq_legal_consent=${CONSENT_VERSION}; theme=dark`)).toBe(true);
  });
});
