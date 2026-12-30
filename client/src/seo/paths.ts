import type { Lang } from '../i18n';
function normalizePublicPath(raw: string): string {
  const collapsed = raw.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return collapsed || '/';
}

/** Real public URLs; private routes retain the existing fragment contract. */
export function publicHref(hash: string, lang: Lang): string {
  const trimmed = hash.trim();
  const normalized = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  const clean = normalizePublicPath(normalized);
  if (clean === '/') return '/' + lang;
  const lower = clean.toLowerCase();
  if (lower === '/packages' || lower === '/exams') return '/' + lang + '/courses';
  if (/^\/packages\/([^/?#]+)$/.test(lower)) {
    return '/' + lang + '/package/' + clean.slice('/packages/'.length);
  }
  if (lower === '/shipping') return '/' + lang + '/delivery';
  if (lower === '/contact' || lower === '/contact-us') return '/' + lang + '/support';
  if (lower === '/about-us') return '/' + lang + '/about';
  if (/^\/(courses(?:\/[^/?#]+)?|exam\/[^/?#]+|package\/[^/?#]+|support|about|delivery|terms|privacy|refunds)$/.test(lower)) {
    if (lower.startsWith('/courses/')) return '/' + lang + '/courses/' + clean.slice('/courses/'.length);
    if (lower.startsWith('/exam/')) return '/' + lang + '/exam/' + clean.slice('/exam/'.length);
    if (lower.startsWith('/package/')) return '/' + lang + '/package/' + clean.slice('/package/'.length);
    return '/' + lang + lower;
  }
  return hash;
}
export function publicLocation(path: string): { lang: Lang; hash: string } | null {
  const clean = normalizePublicPath(path);
  const match = /^\/(ar|en)(\/.*)?$/i.exec(clean);
  if (!match) return null;
  return { lang: match[1]!.toLowerCase() as Lang, hash: '#' + (match[2] || '/') };
}

export function alternatePublicHref(path: string, lang: Lang, hash = ''): string | undefined {
  const next = lang === 'ar' ? 'en' : 'ar';
  if (hash.startsWith('#/')) {
    const href = publicHref(hash, next);
    return href === hash ? undefined : href;
  }
  return '/' + next + path.slice(3);
}
