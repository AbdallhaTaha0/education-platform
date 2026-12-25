import { useRef } from 'react';
import { publicHref } from '../../../seo/paths';
import { IconArrowEnd } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import { useAuth } from '../../../auth';
import { gradeLabel } from '../../academic/model';
import { homeHeroImage, homeHeroImageSrcSet, homeHeroImageSizes } from '../../../seo/metadata';
import {
  HeroCodeBackdrop,
  HeroStageOverlay,
  HeroStageUnderlay,
  useHeroCodeMotion,
} from './HeroCodeField';
import { BTN_HERO_CYAN, BTN_HERO_OUTLINE, type CopyFn } from '../homeData';

interface HomeHeroSectionProps {
  c: CopyFn;
  onJumpTo: (id: string) => void;
  onSelectGrade: (grade: string) => void;
}

export function HomeHeroSection({
  c,
  onJumpTo,
  onSelectGrade,
}: HomeHeroSectionProps): JSX.Element {
  const { t, lang } = useLang();
  const { user } = useAuth();
  const heroRef = useRef<HTMLElement | null>(null);
  const ar = lang === 'ar';
  const workspaceHref = user?.role === 'ADMIN' ? '#/admin/summary' : '#/dashboard';

  useHeroCodeMotion(heroRef);

  return (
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

          <div className="hl-hero-actions mb-4 flex flex-col gap-2.5 min-[420px]:flex-row min-[420px]:flex-wrap min-[420px]:items-center min-[481px]:mb-6 min-[481px]:gap-3.5">
            <a
              className={`${BTN_HERO_CYAN} min-h-[46px] w-full whitespace-nowrap px-4 text-sm min-[420px]:w-auto min-[481px]:min-h-[54px] min-[481px]:px-7 min-[481px]:text-base`}
              href={publicHref('#/courses', lang)}
            >
              <span>{c('ابدأ بالمعاينة المجانية', 'Start with a free preview')}</span>
              <IconArrowEnd size={18} />
            </a>
            {user ? (
              <a
                className={`${BTN_HERO_OUTLINE} min-h-[46px] w-full whitespace-nowrap px-4 text-sm min-[420px]:w-auto min-[481px]:min-h-[54px] min-[481px]:px-7 min-[481px]:text-base`}
                href={workspaceHref}
              >
                {user.role === 'ADMIN' ? c('لوحة الإدارة', 'Admin') : c('دوراتي', 'My learning')}
              </a>
            ) : (
              <button
                type="button"
                className={`${BTN_HERO_OUTLINE} min-h-[46px] w-full whitespace-nowrap px-4 text-sm min-[420px]:w-auto min-[481px]:min-h-[54px] min-[481px]:px-7 min-[481px]:text-base`}
                onClick={() => onJumpTo('how-title')}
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
                  onSelectGrade(g);
                  onJumpTo('catalog-title');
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
            onClick={() => onJumpTo('catalog-title')}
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
  );
}
