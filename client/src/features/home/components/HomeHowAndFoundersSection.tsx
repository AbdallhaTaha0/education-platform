import { publicHref } from '../../../seo/paths';
import type { Lang } from '../../../i18n';
import { BTN_CYAN, getEnrollmentSteps, getFounderStories, type CopyFn } from '../homeData';

interface HomeHowAndFoundersSectionProps {
  lang: Lang;
  c: CopyFn;
}

export function HomeHowAndFoundersSection({
  lang,
  c,
}: HomeHowAndFoundersSectionProps): JSX.Element {
  const steps = getEnrollmentSteps(c);
  const founderStories = getFounderStories(c);

  return (
    <section
      id="how"
      aria-labelledby="how-title"
      className="bg-surface py-10 text-ink min-[641px]:py-14"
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
            <p className="mt-1.5 mb-0 text-base font-semibold text-ink/80">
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
              className="flex flex-col items-start rounded-[18px] border border-border-strong/70 bg-elevated px-4 py-5 text-start shadow-rest transition-[transform,box-shadow] duration-200 hover:-translate-y-[3px] hover:shadow-lift min-[961px]:px-6 min-[961px]:py-[26px]"
            >
              <span
                aria-hidden="true"
                className="mb-3.5 inline-grid h-[42px] w-[42px] place-items-center rounded-[12px] bg-selected text-[19px] font-black tabular-nums text-primary-strong border border-primary/30"
              >
                {index + 1}
              </span>
              <h3 className="m-0 mb-2 text-[18.5px] font-black text-ink">{title}</h3>
              <p className="m-0 text-[14.5px] font-semibold text-ink/85">{body}</p>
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
            className={`${BTN_CYAN} min-h-[44px] w-full whitespace-nowrap px-[18px] text-[13.5px] min-[481px]:w-auto`}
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
              className="overflow-hidden rounded-[20px] border border-border bg-elevated shadow-rest transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-lift"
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
                <div className="font-display text-[12.5px] font-extrabold tracking-[0.08em] text-primary-strong">
                  <bdi dir="ltr">{story.tag}</bdi>
                </div>
                <h3 className="mt-1 mb-2 text-[19px] font-black text-ink">{story.title}</h3>
                <p className="m-0 text-[14.5px] font-semibold text-muted">{story.description}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
