import type { Lang } from '../i18n';
import type { Route } from '../routes';
import type { PublicPageData } from './publicData';
import { getHomeFaqs } from '../features/home/faqData';
import { routeDocumentTitle } from '../pageTitles';
import { ar } from '../locales/ar';
import { en } from '../locales/en';
import { SOCIAL_SAME_AS_URLS } from '../brand';
import hero640 from '../assets/fayq-founders-640.webp';
import hero from '../assets/fayq-founders-1280.webp';
import hero1920 from '../assets/fayq-founders-1920.webp';

export const homeHeroImage = hero;
export const homeHeroImageSrcSet = `${hero640} 640w, ${hero} 1280w, ${hero1920} 1920w`;
export const homeHeroImageSizes = '(max-width: 640px) calc(100vw - 32px), (max-width: 960px) 640px, 600px';

function normalizeMetaDescription(raw: string, maxLength = 160): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;
  const sliced = collapsed.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxLength * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[.,;:—–-]+$/, '').trimEnd()}…`;
}

function publicImage(
  origin: string,
  coverUrl?: string | null,
  entityId?: string,
  kind: 'courses' | 'packages' = 'courses',
): { url: string; isHero: boolean } {
  if (coverUrl) {
    try {
      const cover = new URL(coverUrl, origin);
      const version = cover.searchParams.get('v');
      const packagePath = /^\/catalog\/packages\/([0-9a-f-]{36})\/cover$/i.exec(cover.pathname);
      const coursePath = /^\/catalog\/courses\/([0-9a-f-]{36})\/cover$/i.exec(cover.pathname);
      const matchesEntity =
        kind === 'packages'
          ? packagePath?.[1]?.toLowerCase() === entityId?.toLowerCase() || Boolean(coursePath)
          : coursePath?.[1]?.toLowerCase() === entityId?.toLowerCase();
      if (
        cover.origin === origin &&
        matchesEntity &&
        cover.searchParams.size === 1 &&
        version &&
        /^[0-9a-f-]{36}$/i.test(version)
      ) {
        return {
          url: new URL(`/api${cover.pathname}?v=${encodeURIComponent(version)}`, origin).href,
          isHero: false,
        };
      }
    } catch {
      // Fall back to the public brand image if a cover URL is malformed.
    }
  }
  return { url: new URL(hero, origin).href, isHero: true };
}

const copy = {
  ar: {
    home: [
      'فايق (FAYQ) | كورسات برمجة و Programming & AI لأولى وتانية ثانوي',
      'منصة فايق (FAYQ) لتعلم البرمجة والذكاء الاصطناعي اونلاين لطلاب أولى وتانية ثانوي في مصر. كورسات مسجلة، معاينة مجانية، اختبارات، وواجبات بتصحيح فعلي.',
    ],
    courses: [
      'كورسات البرمجة والباقات للثانوية | فايق (FAYQ)',
      'تصفح كورسات Programming & AI اونلاين لطلاب أولى وتانية ثانوي (عربي ولغات) على منصة فايق (FAYQ). قارن بين الكورسات والباقات وابدأ بالمعاينة المجانية.',
    ],
    support: [
      'الدعم الفني والمساعدة — الاشتراك والشحن | فايق (FAYQ)',
      'مركز مساعدة منصة فايق (FAYQ): إجابات سريعة حول إنشاء الحساب، شحن المحفظة عبر إنستاباي وفودافون كاش، استخدام أكواد الخصم والرصيد، الاشتراك في الكورسات، والتواصل مع الدعم الفني.',
    ],
    'not-found': ['الصفحة غير موجودة | FAYQ', 'اتأكد من الرابط أو ارجع تصفّح كورسات البرمجة على FAYQ.'],
    about: [
      'عن منصة فايق (FAYQ) — تعليم البرمجة والذكاء الاصطناعي',
      'تعرّف على منصة فايق (FAYQ): منصة تعليمية مصرية عبر الإنترنت تقدّم دورات برمجة وذكاء اصطناعي مسجّلة لطلاب أولى وتانية ثانوي باللغتين العربية والإنجليزية.',
    ],
    delivery: [
      'سياسة التوصيل والشحن الرقمي | فايق (FAYQ)',
      'تُقدّم منصة فايق دورات رقمية مسجّلة فقط بتسليم فوري داخل حساب الطالب بعد تأكيد الدفع، بدون شحن مادي وبدون أي رسوم توصيل.',
    ],
    terms: [
      'الشروط والأحكام | فايق (FAYQ)',
      'الشروط والأحكام المنظمة لاستخدام منصة فايق (FAYQ)، الأسعار بالجنيه المصري، طرق شحن المحفظة عبر إنستاباي وفودافون كاش، وحماية المحتوى.',
    ],
    privacy: [
      'سياسة الخصوصية | فايق (FAYQ)',
      'سياسة خصوصية منصة فايق (FAYQ): كيف نجمع بيانات الطلاب ونحميها. لا نقوم بتخزين أرقام البطاقات البنكية وتتم معالجة المدفوعات عبر بوابات مرخّصة.',
    ],
    refunds: [
      'سياسة الاستبدال والاسترجاع | فايق (FAYQ)',
      'شروط الاستبدال والاسترجاع على منصة فايق (FAYQ) للدورات والباقات الرقمية بالجنيه المصري، بما في ذلك الاسترجاع خلال 14 يومًا للدورات غير المشاهدة.',
    ],
  },
  en: {
    home: [
      'FAYQ | Online Programming & Coding Courses for High School',
      'FAYQ is an online programming platform for high school and secondary students in Egypt. Recorded coding lessons, monthly courses, exam revisions, study packages, and quizzes.',
    ],
    courses: [
      'High School Programming Courses, Revisions & Packages | FAYQ',
      'Browse recorded high school programming and coding courses by grade, term, and academic year. Compare monthly classes, exam revisions, study packages, and access plans.',
    ],
    support: [
      'Help & Support — Enrollment, Wallet & Courses | FAYQ',
      'FAYQ Help Center: answers on account sign-in, wallet recharge, subscribing to recorded programming courses, lessons, assessments, and contacting support.',
    ],
    'not-found': ['Page not found | FAYQ', 'Check the link or browse programming courses on FAYQ.'],
    about: [
      'About FAYQ — Online Programming & AI Education',
      'Learn about FAYQ, an Egyptian online learning platform delivering recorded programming and AI courses for secondary-school students in Arabic and English.',
    ],
    delivery: [
      'Delivery & Shipping Policy (Digital Courses) | FAYQ',
      'FAYQ delivers recorded digital courses with instant account activation after payment confirmation. Zero shipping fees and no physical courier.',
    ],
    terms: [
      'Terms & Conditions | FAYQ',
      'Terms and Conditions governing FAYQ account usage, EGP pricing, wallet recharge via InstaPay and Vodafone Cash, and intellectual property.',
    ],
    privacy: [
      'Privacy Policy | FAYQ',
      'FAYQ Privacy Policy: how we collect and protect student data. We never store bank card details; online payments are processed by licensed gateways.',
    ],
    refunds: [
      'Return & Refund Policy | FAYQ',
      'Exchange and refund policy for FAYQ recorded digital courses and packages in EGP, including 14-day unwatched eligibility.',
    ],
  },
};

const pageKeywords = {
  ar: 'منصة فايق, فايق للبرمجة, منصة FAYQ, كورسات برمجة اولى ثانوي, كورسات برمجة تانية ثانوي, Programming and AI ثانوي, تعلم البرمجة اونلاين مصر, كورسات برمجة عربي ولغات, باقات كورسات برمجة',
  en: 'FAYQ, high school programming courses, secondary school coding courses, learn programming online Egypt, recorded coding lessons, programming exam revisions, coding quizzes',
};
export function pageMetadata(lang: Lang, route: Route, data: PublicPageData | null) {
  const localized = copy[lang];
  const base = localized[route as keyof typeof localized];
  const course = route === 'course-detail' ? data?.course : undefined;
  const pkg = route === 'package' ? data?.pkg : undefined;
  const exam = route === 'exam-detail' ? data?.exam : undefined;
  const item = course ?? pkg ?? exam;
  const title = item
    ? (lang === 'ar' ? item.titleAr : item.titleEn) + ' | FAYQ'
    : (base?.[0] ?? routeDocumentTitle(lang, route, lang === 'ar' ? ar : en));
  const rawDescription = item
    ? (lang === 'ar' ? item.titleAr + ' — ' + item.descriptionAr : item.titleEn + ' — ' + item.descriptionEn)
    : (base?.[1] ?? (lang === 'ar' ? 'حسابك على FAYQ.' : 'Your account workspace on FAYQ.'));
  const description = item ? normalizeMetaDescription(rawDescription) : rawDescription;
  const publicPage = ['home', 'courses', 'course-detail', 'package', 'exam-detail', 'support', 'about', 'delivery', 'terms', 'privacy', 'refunds'].includes(route);
  const valid =
    data?.page === route &&
    (route !== 'course-detail' || !!course) &&
    (route !== 'package' || !!pkg?.available) &&
    (route !== 'exam-detail' || !!exam);
  const indexable = publicPage && valid && data?.pageSize === 10 && !!data?.indexing && !!data.origin;
  const path = data?.path ?? '/' + lang;
  const canonical =
    publicPage && valid && data?.pageSize === 10 && data?.origin ? data.origin + path : undefined;
  const alternatives = canonical
    ? ['ar', 'en'].map((language) => ({
        lang: language,
        url: data!.origin + '/' + language + path.slice(3),
      }))
    : [];
  const resolvedImage = data?.origin
    ? publicImage(
        data.origin,
        route === 'course-detail' ? course?.coverUrl : route === 'package' ? pkg?.coverUrl : undefined,
        route === 'course-detail' ? course?.id : route === 'package' ? pkg?.id : undefined,
        route === 'package' ? 'packages' : 'courses',
      )
    : undefined;
  const image = resolvedImage?.url;
  const imageAlt = item
    ? (lang === 'ar' ? item.titleAr : item.titleEn)
    : (lang === 'ar' ? 'منصة فايق (FAYQ) لتعليم البرمجة والذكاء الاصطناعي' : 'FAYQ — Online Programming & AI Education');
  const imageDimensions = resolvedImage?.isHero ? { width: '1280', height: '720' } : undefined;
  const schema: Record<string, unknown>[] = [];
  if (canonical && publicPage && valid) {
    schema.push({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      description,
      url: canonical,
      inLanguage: lang,
      keywords: pageKeywords[lang],
    });
    if (route === 'home')
      schema.push(
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: 'FAYQ',
          url: data!.origin + '/',
          inLanguage: ['ar', 'en'],
        },
        {
          '@context': 'https://schema.org',
          '@type': 'EducationalOrganization',
          name: 'FAYQ',
          alternateName: 'فايق',
          url: data!.origin + '/',
          logo: {
            '@type': 'ImageObject',
            url: data!.origin + '/brand/fayq-logo-512.png',
            width: 512,
            height: 512,
          },
          description,
          areaServed: { '@type': 'Country', name: 'Egypt' },
          sameAs: [...SOCIAL_SAME_AS_URLS],
          knowsAbout: ['Programming', 'AI', 'Computer Science', 'Coding Education', 'البرمجة', 'تعلم البرمجة', 'فايق'],
        },
        {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: getHomeFaqs(lang).map(([question, answer]) => ({
            '@type': 'Question',
            name: question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: answer,
            },
          })),
        },
      );
    if (course)
      schema.push({
        '@context': 'https://schema.org',
        '@type': 'Course',
        name: lang === 'ar' ? course.titleAr : course.titleEn,
        description,
        url: canonical,
        inLanguage: lang,
        ...(image ? { image } : {}),
        provider: { '@type': 'Organization', name: 'FAYQ', url: data!.origin + '/' },
        hasCourseInstance: {
          '@type': 'CourseInstance',
          courseMode: 'online',
          inLanguage: lang,
          ...(course.teacher
            ? {
                instructor: {
                  '@type': 'Person',
                  name: lang === 'ar' ? course.teacher.nameAr : course.teacher.nameEn,
                },
              }
            : {}),
        },
        ...(course.subject
          ? { about: lang === 'ar' ? course.subject.nameAr : course.subject.nameEn }
          : {}),
        ...(course.plans.length > 0
          ? {
              offers:
                course.plans.length === 1
                  ? {
                      '@type': 'Offer',
                      price: (course.plans[0]!.currentPricePiastres / 100).toFixed(2),
                      priceCurrency: 'EGP',
                      category: course.plans[0]!.currentPricePiastres === 0 ? 'Free' : 'Paid',
                      availability: 'https://schema.org/InStock',
                    }
                  : course.plans.map((plan) => ({
                      '@type': 'Offer',
                      price: (plan.currentPricePiastres / 100).toFixed(2),
                      priceCurrency: 'EGP',
                      category: plan.currentPricePiastres === 0 ? 'Free' : 'Paid',
                      availability: 'https://schema.org/InStock',
                    })),
            }
          : {}),
      });
    if (pkg)
      schema.push({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: lang === 'ar' ? pkg.titleAr : pkg.titleEn,
        description,
        url: canonical,
        ...(image ? { image } : {}),
        offers: {
          '@type': 'Offer',
          price: (pkg.pricePiastres / 100).toFixed(2),
          priceCurrency: 'EGP',
          availability: pkg.available
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
        },
      });
    if (course || pkg)
      schema.push({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: lang === 'ar' ? 'الرئيسية' : 'Home',
            item: data!.origin + '/' + lang,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: lang === 'ar' ? 'الكورسات' : 'Courses',
            item: data!.origin + '/' + lang + '/courses',
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: lang === 'ar' ? item!.titleAr : item!.titleEn,
            item: canonical,
          },
        ],
      });
  }
  return {
    title:
      route === 'courses' && data && data.pageNumber > 1
        ? title + (lang === 'ar' ? ' — صفحة ' : ' — Page ') + data.pageNumber
        : title,
    description:
      route === 'courses' && data && data.pageNumber > 1
        ? description + (lang === 'ar' ? ' صفحة ' : ' Page ') + data.pageNumber + '.'
        : description,
    robots: indexable ? 'index, follow' : 'noindex, follow',
    canonical,
    alternatives,
    image,
    imageAlt: image ? imageAlt : undefined,
    imageDimensions,
    preloadImage:
      route === 'home'
        ? { href: hero, srcSet: homeHeroImageSrcSet, sizes: homeHeroImageSizes }
        : (route === 'course-detail' || route === 'package') && resolvedImage && !resolvedImage.isHero
          ? { href: resolvedImage.url }
          : undefined,
    schema,
    lang,
  };
}
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
export function updateDocumentMetadata(
  lang: Lang,
  route: Route,
  data: PublicPageData | null,
): void {
  const meta = pageMetadata(lang, route, data);
  document.title = meta.title;
  const values: Record<string, string | undefined> = {
    description: meta.description,
    robots: meta.robots,
    'og:title': meta.title,
    'og:description': meta.description,
    'og:url': meta.canonical,
    'og:image': meta.image,
    'og:image:alt': meta.imageAlt,
    'og:image:width': meta.imageDimensions?.width,
    'og:image:height': meta.imageDimensions?.height,
    'og:type': 'website',
    'og:site_name': 'FAYQ',
    'og:locale': lang === 'ar' ? 'ar_EG' : 'en_US',
    'og:locale:alternate': lang === 'ar' ? 'en_US' : 'ar_EG',
    'twitter:card': meta.image ? 'summary_large_image' : 'summary',
    'twitter:title': meta.title,
    'twitter:description': meta.description,
    'twitter:image': meta.image,
  };
  for (const [key, value] of Object.entries(values)) {
    const attribute = key.startsWith('og:') ? 'property' : 'name';
    let node = document.head.querySelector<HTMLMetaElement>(
      'meta[' + attribute + '="' + key + '"]',
    );
    if (value === undefined) {
      node?.remove();
      continue;
    }
    if (!node) {
      node = document.createElement('meta');
      node.setAttribute(attribute, key);
      document.head.append(node);
    }
    node.content = value;
  }
  document.head
    .querySelectorAll('link[rel="canonical"],link[hreflang],script[data-seo-schema]')
    .forEach((node) => node.remove());
  if (meta.canonical) {
    const link = document.createElement('link');
    link.rel = 'canonical';
    link.href = meta.canonical;
    document.head.append(link);
  }
  for (const alternate of [
    ...meta.alternatives,
    ...(meta.alternatives.length ? [{ lang: 'x-default', url: meta.alternatives[0]!.url }] : []),
  ]) {
    const link = document.createElement('link');
    link.rel = 'alternate';
    link.hreflang = alternate.lang;
    link.href = alternate.url;
    document.head.append(link);
  }
  if (meta.schema.length) {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.dataset['seoSchema'] = '';
    script.textContent = safeJson(meta.schema);
    document.head.append(script);
  }
}
