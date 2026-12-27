/**
 * FAYQ product identity (single source of truth).
 *
 * The product name is a proper noun and is never translated, transliterated or
 * respelled: it is the literal string `FAYQ` in the Arabic and the English
 * interface, in the document title, and in metadata. Only the surrounding
 * descriptor and the slogan are localized.
 *
 * Components must import from here instead of repeating the name, so a future
 * rebrand is a single-file change.
 */

export const PRODUCT_NAME = 'FAYQ';

/** Approved English slogan, used exactly as written. */
export const SLOGAN_EN = 'Learn It. Code It. Get It.';

/**
 * Natural Arabic rendering of the approved English slogan. The Arabic interface
 * shows this; the product name itself stays `FAYQ`.
 *
 * Owner-specified wording: "اتعلمها. برمجها. اعملها."
 */
export const SLOGAN_AR = 'اتعلمها. برمجها. اعملها.';

export type BrandLang = 'ar' | 'en';

export interface BrandStrings {
  /** Always the literal product name, in both languages. */
  name: typeof PRODUCT_NAME;
  tagline: string;
  /** Short descriptor shown under the name in the header. */
  sub: string;
  /** Footer line. */
  footer: string;
  /** `<meta name="description">` content. */
  description: string;
  /** `lang` attribute value for the Arabic interface. */
  htmlLang: 'ar' | 'en';
}

const AR: BrandStrings = {
  name: PRODUCT_NAME,
  tagline: SLOGAN_AR,
  sub: 'كورسات برمجة مسجّلة',
  footer: `${PRODUCT_NAME} — كورسات برمجة مسجّلة.`,
  description: `${PRODUCT_NAME} — منصة مصرية لكورسات البرمجة المسجّلة لطلاب المرحلة الثانوية. ${SLOGAN_AR}`,
  htmlLang: 'ar',
};

const EN: BrandStrings = {
  name: PRODUCT_NAME,
  tagline: SLOGAN_EN,
  sub: 'Recorded programming courses',
  footer: `${PRODUCT_NAME} — recorded programming courses.`,
  description: `${PRODUCT_NAME} — a learning platform for recorded programming courses on fixed-duration subscriptions. ${SLOGAN_EN}`,
  htmlLang: 'en',
};

const BY_LANG: Record<BrandLang, BrandStrings> = { ar: AR, en: EN };

export function brandFor(lang: BrandLang): BrandStrings {
  return BY_LANG[lang === 'en' ? 'en' : 'ar'];
}

/**
 * Document title for a screen. The product name always leads so the tab is
 * identifiable in both languages, and the name itself is never localized.
 */
export function documentTitleFor(lang: BrandLang, section?: string): string {
  const base = brandFor(lang);
  return section === undefined || section === ''
    ? `${base.name} — ${base.tagline}`
    : `${section} | ${base.name}`;
}

export type SocialPlatformId = 'youtube' | 'instagram' | 'facebook' | 'tiktok';

export interface SocialAccount {
  id: SocialPlatformId;
  nameAr: string;
  nameEn: string;
  handle: string;
  href: string;
  /** Accessible label for icon-only links (always starts with platform name for WCAG 2.5.3). */
  ariaAr: string;
  ariaEn: string;
  /** True only for permanent canonical profile URLs safe to publish in Google JSON-LD `sameAs`. */
  canonicalForSeo: boolean;
}

/**
 * Official FAYQ social channels (query/tracking params stripped).
 * All four render in Footer, About, and Support; only permanent canonical URLs
 * (`canonicalForSeo: true`) are emitted in EducationalOrganization JSON-LD `sameAs`.
 */
export const SOCIAL_ACCOUNTS: readonly SocialAccount[] = [
  {
    id: 'youtube',
    nameAr: 'يوتيوب',
    nameEn: 'YouTube',
    handle: 'FAYQ',
    // Temporary handle URL (renaming in 14 days) — swap to permanent /channel/UC... URL and flip canonicalForSeo to true.
    href: 'https://www.youtube.com/@seifwaled_789',
    ariaAr: 'يوتيوب — FAYQ (يفتح في تبويب جديد)',
    ariaEn: 'YouTube — FAYQ (opens in a new tab)',
    canonicalForSeo: false,
  },
  {
    id: 'instagram',
    nameAr: 'إنستجرام',
    nameEn: 'Instagram',
    handle: '@fayqedu',
    href: 'https://www.instagram.com/fayqedu',
    ariaAr: 'إنستجرام — @fayqedu (يفتح في تبويب جديد)',
    ariaEn: 'Instagram — @fayqedu (opens in a new tab)',
    canonicalForSeo: true,
  },
  {
    id: 'facebook',
    nameAr: 'فيسبوك',
    nameEn: 'Facebook',
    handle: 'FAYQ',
    // Temporary mobile /share/ wrapper — swap to permanent facebook.com/<username> URL and flip canonicalForSeo to true.
    href: 'https://www.facebook.com/share/18sD6kWD94/',
    ariaAr: 'فيسبوك — FAYQ (يفتح في تبويب جديد)',
    ariaEn: 'Facebook — FAYQ (opens in a new tab)',
    canonicalForSeo: false,
  },
  {
    id: 'tiktok',
    nameAr: 'تيك توك',
    nameEn: 'TikTok',
    handle: '@fayqedu',
    href: 'https://www.tiktok.com/@fayqedu',
    ariaAr: 'تيك توك — @fayqedu (يفتح في تبويب جديد)',
    ariaEn: 'TikTok — @fayqedu (opens in a new tab)',
    canonicalForSeo: true,
  },
] as const;

export const SOCIAL_SAME_AS_URLS: readonly string[] = SOCIAL_ACCOUNTS.filter(
  (account) => account.canonicalForSeo,
).map((account) => account.href);
