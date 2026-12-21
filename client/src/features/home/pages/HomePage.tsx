import { useRef, useState, type KeyboardEvent } from 'react';
import { publicHref } from '../../../seo/paths';
import { IconArrowEnd, IconChevronDown } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import { useAuth } from '../../../auth';
import { gradeLabel } from '../../academic/model';
import { homeHeroImage, homeHeroImageSrcSet, homeHeroImageSizes } from '../../../seo/metadata';
import { getHomeFaqs } from '../faqData';
import aliTahaBanner640 from '../../../assets/fayq-ali-taha-640.webp';
import aliTahaBanner1280 from '../../../assets/fayq-ali-taha-1280.webp';
import saifBanner640 from '../../../assets/fayq-saif-640.webp';
import saifBanner1280 from '../../../assets/fayq-saif-1280.webp';
import { HomeCourseCarousel } from '../components/HomeCourseCarousel';
import {
  HeroCodeBackdrop,
  HeroStageOverlay,
  HeroStageUnderlay,
  useHeroCodeMotion,
} from '../components/HeroCodeField';
import { getScrollBehavior } from '../../../utils/scroll';
import '../styles/homeLanding.css';

type AudienceKey = 'student' | 'parent';

interface AudienceCard {
  key: string;
  icon: JSX.Element;
  title: string;
  body: string;
}

interface FounderStory {
  key: string;
  image: string;
  srcSet: string;
  alt: string;
  tag: string;
  title: string;
  description: string;
}

const BTN_CYAN =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-transparent bg-[#00e5f5] font-extrabold text-[#070a0d] no-underline shadow-[var(--elev-btn-primary)] transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-[#2ef0ff] hover:shadow-[var(--elev-btn-primary-hover)] active:translate-y-0 active:scale-[0.98]';

const BTN_HERO_CYAN =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-transparent bg-[var(--hl-cta-bg)] font-extrabold text-[var(--hl-cta-ink)] no-underline shadow-[var(--elev-btn-primary)] transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-[var(--hl-cta-bg-hover)] hover:shadow-[var(--elev-btn-primary-hover)] active:translate-y-0 active:scale-[0.98]';

const BTN_HERO_OUTLINE =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-[var(--hl-outline-border)] bg-[var(--hl-outline-bg)] font-extrabold text-[var(--hl-outline-ink)] no-underline shadow-[var(--elev-btn-ghost)] transition-[transform,background-color,border-color,color] duration-200 hover:-translate-y-0.5 hover:border-[var(--hl-outline-hover-border)] hover:bg-[var(--hl-outline-bg-hover)] hover:text-[var(--hl-outline-hover-ink)] active:translate-y-0 active:scale-[0.98]';

const BTN_DARK =
  'inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-transparent bg-[#070a0d] px-[22px] text-[15px] font-extrabold text-white no-underline shadow-[0_1px_2px_rgba(7,24,36,0.18),0_8px_18px_-6px_rgba(7,24,36,0.28),inset_0_1px_0_rgba(255,255,255,0.12)] transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-[#141f2a] hover:shadow-[0_2px_4px_rgba(7,24,36,0.22),0_12px_24px_-8px_rgba(7,24,36,0.36),inset_0_1px_0_rgba(255,255,255,0.16)] active:translate-y-0 active:scale-[0.98]';

export function HomePage({ onSelectCourse }: { onSelectCourse: (slug: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const { user } = useAuth();
  const [grade, setGrade] = useState('');
  const [audience, setAudience] = useState<AudienceKey>('student');
  const heroRef = useRef<HTMLElement | null>(null);
  const studentTabRef = useRef<HTMLButtonElement | null>(null);
  const parentTabRef = useRef<HTMLButtonElement | null>(null);

  useHeroCodeMotion(heroRef);

  const ar = lang === 'ar';
  const c = (arText: string, enText: string): string => (ar ? arText : enText);
  const workspaceHref = user?.role === 'ADMIN' ? '#/admin/summary' : '#/dashboard';

  function jumpTo(id: string): void {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({
      behavior: getScrollBehavior(),
      block: 'start',
    });
    target.focus({ preventScroll: true });
  }

  function onAudienceKeyDown(e: KeyboardEvent<HTMLButtonElement>, current: AudienceKey): void {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const next: AudienceKey = current === 'student' ? 'parent' : 'student';
      setAudience(next);
      (next === 'student' ? studentTabRef : parentTabRef).current?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setAudience('student');
      studentTabRef.current?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      setAudience('parent');
      parentTabRef.current?.focus();
    }
  }

  const audienceData: Record<AudienceKey, AudienceCard[]> = {
    student: [
      {
        key: 'schedule',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <polygon points="6 4 20 12 6 20 6 4" />
          </svg>
        ),
        title: c('ذاكر في وقتك ومن أي جهاز', 'Study anytime, on any device'),
        body: c(
          'دروس مسجّلة بجودة عالية، تتحكّم في سرعة الفيديو وتكمل من آخر ثانية وقفت عندها سواء من الموبايل أو اللاب توب.',
          'High-quality recorded lessons with speed control and automatic resume from your phone or laptop.',
        ),
      },
      {
        key: 'kit',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
          </svg>
        ),
        title: c('ملفاتك وكويزاتك تحت كل فيديو', 'Notes & quizzes under every video'),
        body: c(
          'بعد كل درس بتلاقي ملف شرح الدرس للتحميل، ملف الواجب، وكويز على الدرس تتأكد بيه إنك فهمت الدرس صح.',
          'Under every lesson you get the lesson notes PDF, homework sheet, and a quiz to verify understanding.',
        ),
      },
      {
        key: 'preview',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
        ),
        title: c('جرّب بنفسك قبل ما تشترك', 'Preview before you enroll'),
        body: c(
          'معاينة مجانية للدرس الأول وفهرس واضح لكل كورس عشان تطمّن لأسلوب الشرح قبل ما تاخد قرار الاشتراك.',
          'A free first-lesson preview and clear course syllabus so you can test the teaching style before enrolling.',
        ),
      },
    ],
    parent: [
      {
        key: 'pricing',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <line x1="2" y1="10" x2="22" y2="10" />
          </svg>
        ),
        title: c('سعر واضح 100% بالجنيه المصري', 'Clear EGP pricing upfront'),
        body: c(
          'كل كورس مكتوب عليه سعره بالجنيه المصري وتفاصيل الوصول بوضوح كامل بدون أي مصاريف خفية أو تجديد تلقائي.',
          'Every course lists its exact price in EGP and access terms upfront with zero hidden fees or auto-renewal.',
        ),
      },
      {
        key: 'tracking',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
        ),
        title: c('متابعة واضحة لتقدّم ابنك', 'Clear progress visibility'),
        body: c(
          'تقدر تطمّن على الدروس اللي خلّصها، نتائج الكويزات، وحالة اشتراكاته كلها من مكان واحد بوضوح.',
          'Keep track of completed lessons, quiz outcomes, and active subscriptions clearly from one place.',
        ),
      },
      {
        key: 'control',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
        ),
        title: c('تحكّم كامل بدون خصم مفاجئ', 'Full control, no surprise charges'),
        body: c(
          'مفيش أي اشتراك تلقائي أو تجديد إجباري؛ تختار الكورس اللي محتاجه وتأكّد الاشتراك بنفسك وقت ما تقرر.',
          'No automatic subscriptions or forced renewals; you pick the course you need and confirm enrollment yourself.',
        ),
      },
    ],
  };

  const steps: ReadonlyArray<readonly [string, string]> = [
    [
      c('اختار الكورس', 'Choose your course'),
      c(
        'راجع المنهج والسعر بالجنيه المصري وشوف المعاينة المجانية للدرس الأول.',
        'Review the syllabus and EGP price, and watch the free first-lesson preview.',
      ),
    ],
    [
      c('أنشئ حسابك وأكّد الاشتراك', 'Create your account & confirm'),
      c(
        'سجّل حسابك في دقيقة، واختار طريقة الدفع المتاحة والمناسبة ليك من صفحة الاشتراك بكل سهولة.',
        'Create your account in a minute and pick the available payment option that suits you on the checkout page.',
      ),
    ],
    [
      c('ابدأ المذاكرة فورًا', 'Start learning right away'),
      c(
        'كل دروسك المسجّلة، ملفات الشرح، الواجبات، والكويزات هتفتح معاك فورًا في «دوراتي» من أي جهاز.',
        'Your recorded lessons, notes PDFs, homework, and quizzes open immediately in My Learning from any device.',
      ),
    ],
  ];

  const faqs = getHomeFaqs(lang);

  // Ali & Taha appear first, ahead of Saif (per owner direction).
  const founderStories: FounderStory[] = [
    {
      key: 'ali-taha',
      image: aliTahaBanner1280,
      srcSet: `${aliTahaBanner640} 640w, ${aliTahaBanner1280} 1280w`,
      alt: c(
        'علي وطه يتعاونان في البرمجة والتعلّم ضمن مشهد لمنصة FAYQ.',
        'Ali and Taha collaborating on programming and learning in a FAYQ scene.',
      ),
      tag: 'ALI · TAHA · TECH & EDUCATION',
      title: c('المؤسسان وقائدا التطوير التقني والمحتوى التعليمي', 'Founders & Technology and Education Leads'),
      description: c(
        'يبنيان منصة FAYQ وتجربتها التعليمية، ويجمعان بين الهندسة البرمجية وتبسيط البرمجة لطلاب ثانوي.',
        'Ali and Taha build the FAYQ platform and its learning experience together, combining software engineering with step-by-step programming courses for high school students.',
      ),
    },
    {
      key: 'saif',
      image: saifBanner1280,
      srcSet: `${saifBanner640} 640w, ${saifBanner1280} 1280w`,
      alt: c('سيف في مشهد إبداعي لإعداد محتوى FAYQ.', 'Saif in a creative FAYQ content production scene.'),
      tag: 'SAIF · FOUNDER & MARKETING',
      title: c('المؤسس وقائد التسويق والهوية الإبداعية', 'Founder & Marketing Lead'),
      description: c(
        'صاحب الفكرة التي انطلقت منها FAYQ، ويقود الهوية الإبداعية وصناعة المحتوى والإنتاج المرئي.',
        'Originator of the FAYQ vision, leading marketing strategy, creative identity, content production, and visual direction.',
      ),
    },
  ];

  return (
    <main id="main" className="hl-root overflow-x-clip bg-canvas text-ink">
      {/* 1. HERO WITH 4-PLANE FLOATING-CODE DEPTH SYSTEM */}
      <section
        ref={heroRef}
        id="hero"
        aria-labelledby="hero-title"
        className="hl-hero relative overflow-hidden bg-[var(--hl-hero-bg)] pt-[72px] pb-[120px] text-[var(--hl-hero-ink)] transition-colors duration-200 min-[481px]:pt-[88px] min-[481px]:pb-[126px] min-[961px]:pt-[86px] min-[961px]:pb-[124px] min-[1280px]:pt-16 min-[1280px]:pb-[124px]"
      >
        <HeroCodeBackdrop lang={lang} />

        <div className="relative z-[2] mx-auto grid w-full max-w-content grid-cols-1 items-center gap-12 px-4 min-[481px]:gap-[54px] min-[481px]:px-5 min-[961px]:grid-cols-[1.04fr_0.96fr] min-[961px]:gap-9 min-[1280px]:grid-cols-[1.06fr_0.94fr] min-[1280px]:gap-12">
          <div>
            <div className="hl-hero-tag mb-3.5 inline-flex items-center gap-2 rounded-full border border-[var(--hl-tag-border)] bg-[var(--hl-tag-bg)] px-[11px] py-[5px] text-[11.5px] font-extrabold text-[var(--hl-tag-ink)] shadow-[var(--elev-1)] min-[481px]:mb-5 min-[481px]:gap-[9px] min-[481px]:px-3.5 min-[481px]:py-1.5 min-[481px]:text-[13px]">
              <span
                aria-hidden="true"
                className="h-[7px] w-[7px] shrink-0 rounded-full bg-current shadow-[0_0_10px_currentColor]"
              />
              <span>
                {c(
                  'أولى وتانية ثانوي · منهج البرمجة والذكاء الاصطناعي',
                  '1st & 2nd Secondary · Programming & AI curriculum',
                )}
              </span>
            </div>

            <h1
              id="hero-title"
              className="m-0 mb-3 text-[clamp(27px,7.6vw,34px)] font-black leading-[1.24] tracking-[-0.015em] text-[var(--hl-hero-ink)] min-[481px]:mb-[18px] min-[481px]:text-[clamp(32px,3.8vw,50px)]"
            >
              {ar ? (
                <>
                  افهم البرمجة والـ AI
                  <br />
                  <span className="relative inline-block px-0.5 text-[var(--hl-badge-accent)]">
                    وتقفلها
                    <svg
                      className="pointer-events-none absolute -bottom-2 -left-1 -right-1 h-3 w-[calc(100%+8px)]"
                      viewBox="0 0 200 18"
                      fill="none"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path d="M3 13C55 3 135 2 197 11" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
                    </svg>
                  </span>{' '}
                  في ثانوي مع <span className="font-display tracking-[0.02em]">FAYQ</span>
                </>
              ) : (
                <>
                  Master Programming &amp; AI
                  <br />
                  <span className="relative inline-block px-0.5 text-[var(--hl-badge-accent)]">
                    and ace it
                    <svg
                      className="pointer-events-none absolute -bottom-2 -left-1 -right-1 h-3 w-[calc(100%+8px)]"
                      viewBox="0 0 200 18"
                      fill="none"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path d="M3 13C55 3 135 2 197 11" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
                    </svg>
                  </span>{' '}
                  with <span className="font-display tracking-[0.02em]">FAYQ</span>
                </>
              )}
            </h1>

            <p className="hl-hero-lead m-0 mb-[18px] max-w-[50ch] text-[14.5px] font-medium leading-[1.65] text-[var(--hl-hero-muted)] min-[481px]:mb-7 min-[481px]:text-[16.5px] min-[481px]:leading-[1.75]">
              {c(
                'شرح مسجّل وبسيط لكل درس في المنهج، مع ملف شرح الدرس، ملف الواجب، وكويز مصحّح فورًا — تذاكر في وقتك ومن موبايلك أو اللاب توب.',
                'Clear recorded lessons for every topic, complete with lesson notes, homework sheet, and instant quiz — study on your schedule from phone or laptop.',
              )}
            </p>

            <div className="hl-hero-actions mb-4 grid grid-cols-[1.35fr_0.65fr] gap-2.5 min-[481px]:mb-6 min-[481px]:flex min-[481px]:flex-wrap min-[481px]:items-center min-[481px]:gap-3.5">
              <a
                className={`${BTN_HERO_CYAN} min-h-[46px] w-full whitespace-nowrap px-3 text-[13.5px] min-[481px]:min-h-[54px] min-[481px]:w-auto min-[481px]:px-7 min-[481px]:text-base`}
                href={publicHref('#/courses', lang)}
              >
                <span>{c('ابدأ بالمعاينة المجانية', 'Start with a free preview')}</span>
                <IconArrowEnd size={18} />
              </a>
              {user ? (
                <a
                  className={`${BTN_HERO_OUTLINE} min-h-[46px] w-full whitespace-nowrap px-3 text-[13.5px] min-[481px]:min-h-[54px] min-[481px]:w-auto min-[481px]:px-7 min-[481px]:text-base`}
                  href={workspaceHref}
                >
                  {user.role === 'ADMIN' ? c('لوحة الإدارة', 'Admin') : c('دوراتي', 'My learning')}
                </a>
              ) : (
                <button
                  type="button"
                  className={`${BTN_HERO_OUTLINE} min-h-[46px] w-full whitespace-nowrap px-3 text-[13.5px] min-[481px]:min-h-[54px] min-[481px]:w-auto min-[481px]:px-7 min-[481px]:text-base`}
                  onClick={() => jumpTo('how-title')}
                >
                  {c('إزاي أشترك؟', 'How it works')}
                </button>
              )}
            </div>

            <div className="hl-hero-checks flex flex-wrap gap-x-3.5 gap-y-2 text-[12.5px] font-bold text-[var(--hl-hero-ink)] opacity-90 min-[481px]:gap-[18px] min-[481px]:text-[13.5px]">
              {[
                c('معاينة مجانية للدرس الأول', 'Free first-lesson preview'),
                c('كويزات وواجبات مصحّحة', 'Graded quizzes & homework'),
                c('أسعار واضحة بالجنيه', 'Clear EGP pricing'),
              ].map((label) => (
                <span key={label} className="inline-flex items-center gap-[7px]">
                  <i
                    aria-hidden="true"
                    className="inline-grid h-5 w-5 shrink-0 place-items-center rounded-[6px] bg-[var(--hl-check-bg)] text-[var(--hl-check-ink)]"
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </i>
                  {label}
                </span>
              ))}
            </div>

            <div className="hl-hero-quick mt-3.5 flex flex-wrap items-center gap-2 border-t border-[var(--hl-quick-border)] pt-3.5 text-[12.5px] font-bold text-[var(--hl-hero-muted)] min-[481px]:mt-[22px] min-[481px]:pt-[18px] min-[481px]:text-[13px]">
              <span>{c('اذهب مباشرة لصفّك:', 'Jump to your grade:')}</span>
              {(['FIRST_SECONDARY', 'SECOND_SECONDARY'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    setGrade(g);
                    jumpTo('catalog-title');
                  }}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border border-[var(--hl-quick-pill-border)] bg-[var(--hl-quick-pill-bg)] px-3.5 text-[12.5px] font-extrabold text-[var(--hl-quick-pill-ink)] shadow-[var(--elev-1)] transition-[border-color,color,transform] duration-150 hover:-translate-y-px hover:border-[var(--hl-quick-pill-hover)] hover:text-[var(--hl-quick-pill-hover)]"
                >
                  {gradeLabel(g, lang)}
                </button>
              ))}
            </div>
          </div>

          <div className="relative px-1 pt-4 pb-5 min-[481px]:mx-auto min-[481px]:w-full min-[481px]:max-w-[640px] min-[481px]:px-[18px] min-[481px]:pt-5 min-[481px]:pb-[26px] min-[961px]:max-w-none min-[961px]:px-3 min-[961px]:pt-3.5 min-[961px]:pb-6 min-[1280px]:pl-2.5 min-[1280px]:pr-1.5 min-[1280px]:pt-3.5 min-[1280px]:pb-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-[4%] inset-y-[8%] z-0 rounded-[36px] bg-[image:var(--hl-stage-halo)] blur-[28px]"
            />

            <HeroStageUnderlay />

            <button
              type="button"
              onClick={() => jumpTo('catalog-title')}
              className="hl-hero-badge--preview absolute left-0 top-0.5 z-[4] inline-flex cursor-pointer items-center gap-1.5 rounded-[12px] border-0 bg-[var(--hl-badge-preview-bg)] px-2.5 py-1.5 text-[11px] font-extrabold text-[var(--hl-badge-ink)] no-underline shadow-[var(--elev-float)] backdrop-blur-[10px] transition-transform duration-200 hover:-translate-y-0.5 min-[481px]:top-0 min-[481px]:gap-2 min-[481px]:px-3.5 min-[481px]:py-2 min-[481px]:text-[12.5px]"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
                className="shrink-0 text-[var(--hl-badge-accent)]"
              >
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
              <span>{c('معاينة مجانية · الدرس الأول', 'Free preview · Lesson 1')}</span>
            </button>

            <div className="relative z-[2] overflow-hidden rounded-[22px] bg-[var(--hl-card-bg)] shadow-[var(--elev-hero)] transition-[transform,box-shadow] duration-300 hover:-translate-y-[3px]">
              <div className="relative overflow-hidden">
                <img
                  src={homeHeroImage}
                  srcSet={homeHeroImageSrcSet}
                  sizes={homeHeroImageSizes}
                  alt={c(
                    'فريق ومؤسسو منصة FAYQ يتعاونون حول حاسوب محمول.',
                    'The FAYQ founders collaborating around a laptop.',
                  )}
                  width={1280}
                  height={800}
                  className="block aspect-[16/10] w-full object-cover"
                  {...({ fetchpriority: 'high' } as Record<string, string>)}
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(7,10,13,0.22)_0%,transparent_35%,rgba(7,10,13,0.28)_100%)]"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hl-strip-border)] bg-[var(--hl-strip-bg)] px-3 py-2.5 text-[var(--hl-strip-ink)] min-[481px]:flex-nowrap min-[481px]:gap-3 min-[481px]:px-[18px] min-[481px]:py-3.5">
                <span
                  data-testid="brand-slogan"
                  className="inline-flex items-center gap-[9px] whitespace-nowrap text-xs font-extrabold min-[481px]:text-[13.5px]"
                >
                  <i aria-hidden="true" className="h-[18px] w-1 shrink-0 rounded bg-[var(--hl-strip-bar)]" />
                  {t.slogan}
                </span>
                <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-[var(--hl-strip-pill-border)] bg-[var(--hl-strip-pill-bg)] px-[9px] py-1 text-[11px] font-bold text-[var(--hl-strip-pill-ink)] min-[481px]:px-3 min-[481px]:py-[5px] min-[481px]:text-xs">
                  <span>{c('دروس مسجّلة · كويزات فورية', 'Recorded lessons · Instant quizzes')}</span>
                </span>
              </div>
            </div>

            <HeroStageOverlay />

            <div className="hl-hero-badge--kit absolute bottom-0.5 right-0 z-[4] inline-flex items-center gap-1.5 rounded-[12px] border-0 bg-[var(--hl-badge-kit-bg)] px-2.5 py-1.5 text-[11px] font-extrabold text-[var(--hl-badge-ink)] shadow-[var(--elev-float)] transition-transform duration-200 hover:-translate-y-0.5 min-[481px]:bottom-2 min-[481px]:right-3 min-[481px]:gap-2 min-[481px]:px-3.5 min-[481px]:py-2 min-[481px]:text-[12.5px] min-[961px]:bottom-0.5 min-[961px]:-right-0.5">
              <i aria-hidden="true" className="h-2 w-2 shrink-0 rounded-[3px] bg-[var(--hl-badge-accent)]" />
              <span>{c('فيديو + ملف شرح + واجب + كويز', 'Video + Notes + Homework + Quiz')}</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. GRADE CARDS + LIVE COURSES CAROUSEL */}
      <HomeCourseCarousel
        grade={grade}
        onGradeChange={setGrade}
        onSelectCourse={onSelectCourse}
      />

      {/* 3. STUDENT vs PARENT VALUE SWITCHER */}
      <section
        id="audience"
        aria-labelledby="audience-title"
        className="bg-[#070a0d] py-14 text-white min-[641px]:py-[88px]"
      >
        <div className="mx-auto w-full max-w-content px-4 min-[481px]:px-5">
          <div className="mb-[22px] flex flex-wrap items-end justify-between gap-3 min-[641px]:mb-[30px] min-[641px]:gap-4">
            <div>
              <h2 id="audience-title" className="m-0 text-[clamp(26px,3.1vw,38px)] font-black leading-[1.22] text-white">
                {c('ليه الطلاب وأولياء الأمور بيختاروا FAYQ؟', 'Why students & parents choose FAYQ')}
              </h2>
              <p className="mt-1.5 mb-0 text-base font-semibold text-[#b5c6d2]">
                {c('اختار وضعك عشان تشوف اللي يهمك بالظبط في المنصة.', 'Pick your view to see what matters most to you.')}
              </p>
            </div>
            <div
              role="tablist"
              aria-label={c('عرض المميزات حسب المستخدم', 'Audience view')}
              className="grid w-full grid-cols-2 gap-1.5 rounded-[14px] border border-white/10 bg-[#0d141b] p-[5px] shadow-[inset_0_2px_6px_rgba(0,0,0,0.45)] min-[641px]:inline-flex min-[641px]:w-auto"
            >
              {(['student', 'parent'] as const).map((key) => {
                const active = audience === key;
                return (
                  <button
                    key={key}
                    ref={key === 'student' ? studentTabRef : parentTabRef}
                    id={`tab-${key}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls="audience-panel"
                    tabIndex={active ? 0 : -1}
                    onClick={() => setAudience(key)}
                    onKeyDown={(e) => onAudienceKeyDown(e, key)}
                    className={`min-h-[44px] cursor-pointer rounded-[10px] border-0 px-[22px] text-[15px] font-extrabold transition-[background-color,color,box-shadow] duration-200 ${
                      active
                        ? 'bg-[#00e5f5] text-[#070a0d] shadow-[0_2px_8px_rgba(0,229,245,0.3),inset_0_1px_0_rgba(255,255,255,0.35)]'
                        : 'bg-transparent text-[#b5c6d2] hover:text-white'
                    }`}
                  >
                    {key === 'student' ? c('أنا طالب', 'Student') : c('أنا ولي أمر', 'Parent')}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            id="audience-panel"
            role="tabpanel"
            aria-labelledby={`tab-${audience}`}
            className="mt-[34px] grid grid-cols-1 gap-3.5 min-[641px]:grid-cols-3 min-[961px]:gap-[22px]"
          >
            {audienceData[audience].map((card) => (
              <div
                key={card.key}
                className="rounded-[20px] bg-[#0d141b] px-4 py-5 shadow-[var(--elev-aud-card)] transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[var(--elev-aud-card-hover)] min-[961px]:px-6 min-[961px]:py-7"
              >
                <div className="mb-[18px] grid h-12 w-12 place-items-center rounded-[14px] bg-[rgba(0,229,245,0.13)] text-[#00e5f5] shadow-[inset_0_0_0_1px_rgba(0,229,245,0.2)]">
                  {card.icon}
                </div>
                <h3 className="m-0 mb-2.5 text-[19.5px] font-black text-white">{card.title}</h3>
                <p className="m-0 text-[15px] font-medium leading-[1.72] text-[#b8c9d4]">{card.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. 3 STEPS + TRANSPARENCY BAR + FOUNDERS */}
      <section
        id="how"
        aria-labelledby="how-title"
        className="bg-white py-14 text-[#070a0d] min-[641px]:py-[84px]"
      >
        <div className="mx-auto w-full max-w-content px-4 min-[481px]:px-5">
          <div className="mb-[22px] flex flex-wrap items-end justify-between gap-3 min-[641px]:mb-[30px] min-[641px]:gap-4">
            <div>
              <h2
                id="how-title"
                tabIndex={-1}
                className="m-0 scroll-mt-[100px] text-[clamp(26px,3.1vw,38px)] font-black leading-[1.22]"
              >
                {c('إزاي تشترك في 3 خطوات؟', 'Enroll in 3 simple steps')}
              </h2>
              <p className="mt-1.5 mb-0 text-base font-semibold text-[#384c5a]">
                {c(
                  'بسيطة وواضحة للطالب ولولي الأمر عشان تبدأ مذاكرة في دقائق.',
                  'Simple and transparent for students and parents — get started in minutes.',
                )}
              </p>
            </div>
          </div>

          <ol className="m-0 mb-6 grid list-none grid-cols-1 gap-3.5 p-0 min-[641px]:grid-cols-3 min-[961px]:gap-[22px]">
            {steps.map(([title, body], index) => (
              <li
                key={title}
                className="rounded-[18px] border border-[#071824]/[0.08] bg-[#f4f8fa] px-4 py-5 shadow-[var(--elev-light-card)] transition-[transform,box-shadow] duration-200 hover:-translate-y-[3px] hover:shadow-[var(--elev-light-card-hover)] min-[961px]:px-6 min-[961px]:py-[26px]"
              >
                <span
                  aria-hidden="true"
                  className="mb-3.5 inline-grid h-[42px] w-[42px] place-items-center rounded-[12px] bg-[#070a0d] text-[19px] font-black text-[#00e5f5] shadow-[0_6px_16px_-4px_rgba(7,24,36,0.35)]"
                >
                  {ar ? ['١', '٢', '٣'][index] : index + 1}
                </span>
                <h3 className="m-0 mb-2 text-[18.5px] font-black">{title}</h3>
                <p className="m-0 text-[14.5px] font-semibold text-[#384c5a]">{body}</p>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap items-center justify-between gap-3.5 rounded-[14px] bg-[#070a0d] p-4 text-sm font-bold text-white shadow-[0_12px_28px_-10px_rgba(7,24,36,0.32)] min-[481px]:px-[22px] min-[481px]:py-[18px]">
            <div>
              <strong className="text-[#00e5f5]">{c('شفافية كاملة:', 'Full transparency:')}</strong>{' '}
              {c(
                'سعر واضح بالجنيه المصري لكل كورس، ومعاينة مجانية للدرس الأول قبل ما تقرر تشترك — بدون أي تجديد تلقائي.',
                'Clear EGP price on every course and a free first-lesson preview before you enroll — zero auto-renewal.',
              )}
            </div>
            <a
              className={`${BTN_CYAN} min-h-[40px] w-full whitespace-nowrap px-[18px] text-[13.5px] min-[481px]:w-auto`}
              href={publicHref('#/courses', lang)}
            >
              {c('تصفّح الكورسات', 'Browse courses')}
            </a>
          </div>

          <div
            id="founders"
            className="mt-9 grid grid-cols-1 gap-3.5 min-[641px]:mt-16 min-[641px]:grid-cols-2 min-[641px]:gap-[18px] min-[961px]:gap-[26px]"
          >
            {founderStories.map((story) => (
              <article
                key={story.key}
                className="overflow-hidden rounded-[20px] border border-[#071824]/[0.08] bg-[#f4f8fa] shadow-[var(--elev-light-card)] transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[var(--elev-light-card-hover)]"
              >
                <img
                  src={story.image}
                  srcSet={story.srcSet}
                  sizes="(max-width: 720px) 100vw, 560px"
                  alt={story.alt}
                  width={1280}
                  height={720}
                  loading="lazy"
                  decoding="async"
                  className="block aspect-video w-full object-cover object-[center_20%]"
                />
                <div className="p-[22px]">
                  <div className="font-display text-[12.5px] font-extrabold tracking-[0.08em] text-[#006b7a]">
                    <bdi dir="ltr">{story.tag}</bdi>
                  </div>
                  <h3 className="mt-1 mb-2 text-[19px] font-black">{story.title}</h3>
                  <p className="m-0 text-[14.5px] font-semibold text-[#384c5a]">{story.description}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 5. FAQ ACCORDION */}
      <section
        id="faq"
        aria-labelledby="faq-title"
        className="border-t border-[#dce8ef] bg-[#f4f8fa] py-[52px] text-[#070a0d] min-[641px]:py-[76px]"
      >
        <div className="mx-auto w-full max-w-content px-4 min-[481px]:px-5">
          <div className="mb-[22px] flex flex-wrap items-end justify-between gap-3 min-[641px]:mb-[30px] min-[641px]:gap-4">
            <div>
              <h2 id="faq-title" className="m-0 text-[clamp(26px,3.1vw,38px)] font-black leading-[1.22]">
                {c('أسئلة بتتكرر كتير', 'Frequently asked questions')}
              </h2>
              <p className="mt-1.5 mb-0 text-base font-semibold text-[#384c5a]">
                {c('إجابات واضحة ومباشرة قبل ما تبدأ.', 'Clear, direct answers before you start.')}
              </p>
            </div>
            <a className={BTN_DARK} href={publicHref('#/support', lang)}>
              {c('تواصل مع الدعم', 'Contact support')}
            </a>
          </div>

          <div className="grid grid-cols-1 gap-3.5 min-[641px]:grid-cols-2 min-[961px]:gap-[18px]">
            {faqs.map(([q, a], idx) => (
              <details
                key={q}
                open={idx === 0}
                className="hl-faq-item group rounded-[16px] border border-[#071824]/[0.08] bg-white px-[22px] py-[18px] shadow-[var(--elev-light-card)] transition-[box-shadow,border-color] duration-200 hover:border-[#006b7a]/[0.28] hover:shadow-[var(--elev-light-card-hover)] open:border-[#006b7a]/[0.28] open:shadow-[var(--elev-light-card-hover)]"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-base font-black">
                  <span>{q}</span>
                  <IconChevronDown
                    size={18}
                    className="shrink-0 text-[#006b7a] transition-transform duration-200 group-open:rotate-180"
                  />
                </summary>
                <p className="mt-3 mb-0 text-[14.5px] font-semibold text-[#384c5a]">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 6. CLOSING CTA */}
      <section
        aria-label={c('ابدأ الآن', 'Get started')}
        className="border-t-[3px] border-[#00e5f5] bg-[#070a0d] py-14 text-center text-white min-[641px]:py-[76px]"
      >
        <div className="mx-auto w-full max-w-content px-4 min-[481px]:px-5">
          <h2 className="m-0 mb-3 text-[clamp(28px,3.6vw,44px)] font-black">
            {c('جاهز تبدأ أول درس مجانًا؟', 'Ready to try your first lesson free?')}
          </h2>
          <p className="mx-auto mb-7 max-w-[50ch] text-[16.5px] font-semibold text-[#b9cad6]">
            {c(
              'اعمل حسابك في دقيقة واحدة وشوف الشرح بنفسك قبل ما تقرر تشترك.',
              'Create your account in a minute and preview the teaching style before enrolling.',
            )}
          </p>
          <a
            className={`${BTN_CYAN} min-h-[54px] px-7 text-base`}
            href={user ? publicHref('#/courses', lang) : '#/register'}
          >
            <span>{user ? c('تصفّح جميع الدورات', 'Browse all courses') : c('إنشاء حساب مجاني الآن', 'Create a free account')}</span>
            <IconArrowEnd size={18} />
          </a>
        </div>
      </section>
    </main>
  );
}
