import { publicHref } from '../../../seo/paths';
import { IconArrowEnd, IconChevronDown } from '../../../components/ui/Icons';
import type { Lang } from '../../../i18n';
import { getHomeFaqs } from '../faqData';
import { BTN_CYAN, BTN_DARK, type CopyFn } from '../homeData';

interface HomeFaqAndCtaProps {
  lang: Lang;
  c: CopyFn;
  isAuthenticated: boolean;
}

export function HomeFaqAndCta({
  lang,
  c,
  isAuthenticated,
}: HomeFaqAndCtaProps): JSX.Element {
  const faqs = getHomeFaqs(lang);

  return (
    <>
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
            href={isAuthenticated ? publicHref('#/courses', lang) : '#/register'}
          >
            <span>
              {isAuthenticated
                ? c('تصفّح جميع الدورات', 'Browse all courses')
                : c('إنشاء حساب مجاني الآن', 'Create a free account')}
            </span>
            <IconArrowEnd size={18} />
          </a>
        </div>
      </section>
    </>
  );
}
