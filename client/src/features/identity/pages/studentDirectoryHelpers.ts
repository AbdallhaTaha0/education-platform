export type StudentDrawerTab = 'profile' | 'subscriptions' | 'wallet' | 'security';

export const STUDENT_DRAWER_TABS: readonly StudentDrawerTab[] = [
  'profile',
  'subscriptions',
  'wallet',
  'security',
];

/**
 * Derive 1–2 uppercase initials from a student's display name (Arabic or Latin).
 */
export function studentInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

/**
 * Compute the next tab for APG tablist keyboard navigation (RTL-aware).
 * Returns null when the key does not navigate tabs.
 */
export function nextDrawerTabOnKey(
  current: StudentDrawerTab,
  key: string,
  rtl: boolean,
): StudentDrawerTab | null {
  const idx = STUDENT_DRAWER_TABS.indexOf(current);
  if (idx === -1) return null;
  const count = STUDENT_DRAWER_TABS.length;
  if (key === 'Home') return STUDENT_DRAWER_TABS[0]!;
  if (key === 'End') return STUDENT_DRAWER_TABS[count - 1]!;
  const forwardKey = rtl ? 'ArrowLeft' : 'ArrowRight';
  const backKey = rtl ? 'ArrowRight' : 'ArrowLeft';
  if (key === forwardKey) {
    return STUDENT_DRAWER_TABS[(idx + 1) % count]!;
  }
  if (key === backKey) {
    return STUDENT_DRAWER_TABS[(idx - 1 + count) % count]!;
  }
  return null;
}

/**
 * Build a sanitized wa.me link for a parent's phone number with a bilingual greeting.
 * Normalizes Egyptian local numbers starting with `0` to `20...`.
 */
export function buildParentWhatsAppUrl(
  rawPhone: string,
  displayName: string,
  ar: boolean,
): string | null {
  const digits = rawPhone.trim().replace(/\D/g, '');
  if (!digits) return null;
  const e164 = digits.startsWith('0') ? `20${digits.slice(1)}` : digits;
  const text = ar
    ? `السلام عليكم ولي أمر الطالب ${displayName}، معكم فريق منصة FAYQ لمتابعة مستوى الطالب الدراسي.`
    : `Hello parent of ${displayName}, reaching out from FAYQ Education Platform regarding your student's progress.`;
  return `https://wa.me/${e164}?text=${encodeURIComponent(text)}`;
}
