import { publicHref } from '../../../../seo/paths';
import { useLang } from '../../../../i18n';
import { Card, Container } from '../../../../components/ui/Card';
import { IconArrowEnd } from '../../../../components/ui/Icons';
import { SocialLinks } from '../../../../components/ui/SocialLinks';

export function AboutPage(): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  return (
    <Container>
      <main id="main" className="mx-auto max-w-[760px] space-y-6 py-10 text-start md:py-14">
        <div className="space-y-2">
          <h1 className="page-title text-ink">
            {ar ? 'عن منصة FAYQ (فايق)' : 'About FAYQ'}
          </h1>
          <p className="text-sm leading-relaxed text-muted sm:text-base">
            {ar
              ? 'منصة تعليمية إلكترونية مصرية متخصصة في تدريس البرمجة والذكاء الاصطناعي لطلاب المرحلة الثانوية (أولى وتانية ثانوي).'
              : 'An Egyptian online educational platform specializing in programming and AI courses for secondary-school students (Grades 10 & 11).'}
          </p>
        </div>
        <Card elevated className="space-y-6 rounded-2xl !p-6 sm:!p-8">
          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-ink">
              {ar ? 'رسالتنا التعليمية' : 'Our Mission'}
            </h2>
            <p className="text-sm leading-relaxed text-muted sm:text-base">
              {ar
                ? 'نهدف في FAYQ إلى جعل تعلم البرمجة والذكاء الاصطناعي واضحًا وعمليًا لطلاب الثانوية في مصر باللغتين العربية والإنجليزية، من خلال شرح مبسّط ومنظّم يربط المنهج الدراسي بالتطبيق العملي والتقييم المستمر.'
                : 'FAYQ makes learning programming and AI clear and practical for high school students in Egypt in both Arabic and English—combining structured recorded lessons with hands-on assessments and guided progression.'}
            </p>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-ink">
              {ar ? 'ماذا نقدّم؟' : 'What We Offer'}
            </h2>
            <ul className="list-disc space-y-1.5 ps-5 text-sm leading-relaxed text-muted sm:text-base">
              <li>
                {ar
                  ? 'دورات وباقات برمجة مسجّلة متاحة على مدار الساعة داخل حساب الطالب.'
                  : 'Recorded programming courses and 3-course study packages accessible 24/7 inside the student account.'}
              </li>
              <li>
                {ar
                  ? 'معاينة مجانية للدروس التعريفية قبل الاشتراك، وأسعار واضحة بالجنيه المصري (EGP).'
                  : 'Free preview lessons before purchase and transparent pricing in Egyptian Pounds (EGP).'}
              </li>
              <li>
                {ar
                  ? 'اختبارات اختيار من متعدد ومقالية بمراجعة حقيقية وتتبّع تقدّم الطالب.'
                  : 'Multiple-choice and essay assessments with real review and structured progress tracking.'}
              </li>
              <li>
                {ar
                  ? 'شحن مرن وسهل للمحفظة بالجنيه المصري عبر إنستاباي (InstaPay) أو فودافون كاش (Vodafone Cash) مع مراجعة سريعة لإيصال التحويل.'
                  : 'Flexible EGP wallet top-up via InstaPay or Vodafone Cash with fast manual verification of your transfer receipt.'}
              </li>
            </ul>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-ink">
              {ar ? 'مقر التشغيل والتواصل' : 'Operations & Contact'}
            </h2>
            <p className="text-sm leading-relaxed text-muted sm:text-base">
              {ar
                ? 'تعمل منصة FAYQ عبر الإنترنت في جمهورية مصر العربية (القاهرة، مصر — دون مقر لاستقبال الزوار). لأي استفسار، تواصل معنا عبر صفحة المساعدة والدعم.'
                : 'FAYQ operates online across Egypt (Cairo, Egypt — online-only with no walk-in office). For inquiries, reach our team through the Help & Support page.'}
            </p>
            <SocialLinks variant="icons" showLabel className="pt-2" />
          </section>
          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <a
              href={publicHref('#/courses', lang)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover"
            >
              <span>{ar ? 'تصفّح الكورسات والباقات' : 'Browse courses & packages'}</span>
              <IconArrowEnd size={16} />
            </a>
            <a
              href={publicHref('#/support', lang)}
              className="inline-flex min-h-[44px] items-center rounded-control border border-border px-4 py-2 text-sm font-bold text-ink no-underline transition-colors hover:border-primary-strong hover:text-primary-strong"
            >
              {ar ? 'تواصل معنا' : 'Contact us'}
            </a>
          </div>
        </Card>
      </main>
    </Container>
  );
}
