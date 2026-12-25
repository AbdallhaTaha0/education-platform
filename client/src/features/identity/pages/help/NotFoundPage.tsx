import { publicHref } from '../../../../seo/paths';
import { useLang } from '../../../../i18n';
import { Card, Container } from '../../../../components/ui/Card';
import { IconArrowEnd, IconInfo } from '../../../../components/ui/Icons';

export function NotFoundPage(): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  return (
    <Container>
      <main id="main" className="flex py-8 text-start md:min-h-[60vh] md:items-center md:py-14">
        <Card elevated className="mx-auto w-full max-w-[68ch] rounded-2xl !p-6 sm:!p-8">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-pending-fg/40 bg-pending-bg text-pending-fg">
              <IconInfo size={20} />
            </span>
            <h1 className="page-title text-ink">{ar ? 'الصفحة غير موجودة' : 'Page not found'}</h1>
          </div>
          <p className="my-4 max-w-[68ch] text-base leading-relaxed text-muted">
            {ar
              ? 'تحقّق من الرابط أو تصفّح الدورات المتاحة.'
              : 'Check the link or browse the available courses.'}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <a
              className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2.5 font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
              href={publicHref('#/courses', lang)}
            >
              <span>{ar ? 'تصفّح الدورات' : 'Browse courses'}</span>
              <IconArrowEnd size={17} />
            </a>
            <a
              className="inline-flex min-h-[44px] items-center text-sm font-bold text-muted underline underline-offset-4 transition-colors hover:text-primary-strong"
              href={publicHref('#/', lang)}
            >
              {ar ? 'الصفحة الرئيسية' : 'Home'}
            </a>
            <a
              className="inline-flex min-h-[44px] items-center text-sm font-bold text-muted underline underline-offset-4 transition-colors hover:text-primary-strong"
              href={publicHref('#/support', lang)}
            >
              {ar ? 'المساعدة والدعم' : 'Help & support'}
            </a>
          </div>
        </Card>
      </main>
    </Container>
  );
}
