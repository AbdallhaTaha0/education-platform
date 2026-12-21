import { useLang } from '../../i18n';
import { Container } from '../ui/Card';
import { PaymentBadges } from '../ui/PaymentBadges';
import { publicHref } from '../../seo/paths';
import { Wordmark } from '../ui/Wordmark';

export function Footer({ compact = false }: { compact?: boolean } = {}): JSX.Element {
  const { lang, t } = useLang();
  const label = (ar: string, en: string): string => lang === 'ar' ? ar : en;
  if (compact) {
    return (
      <footer className="mt-auto border-t border-border/70 bg-surface py-4 text-xs text-muted sm:text-sm">
        <Container>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-semibold text-ink/80">
              {label('لوحة إدارة منصة FAYQ', 'FAYQ Admin workspace')}
            </p>
            <div className="flex items-center gap-4">
              <a
                href="#/admin/support"
                className="inline-flex min-h-[44px] items-center font-semibold text-admin underline underline-offset-4"
              >
                {label('بيانات الدعم', 'Support settings')}
              </a>
              <p dir="ltr" className="tabular-nums text-muted">
                © {new Date().getFullYear()} FAYQ
              </p>
            </div>
          </div>
        </Container>
      </footer>
    );
  }
  return (
    <footer className="mt-auto border-t border-border bg-surface pb-6 pt-10 text-sm text-muted max-md:pb-[calc(8rem+env(safe-area-inset-bottom))]">
      <Container>
        <div className="grid grid-cols-2 gap-8 md:grid-cols-[2fr_1fr_1fr]">
          <div className="col-span-full md:col-auto [&_p]:mt-2.5 [&_p]:max-w-[34ch] [&_p]:leading-relaxed">
            <a className="inline-flex min-h-[44px] items-center text-ink transition-opacity hover:opacity-90" href={publicHref('#/', lang)} aria-label={label('FAYQ — الرئيسية', 'FAYQ — Home')}>
              <Wordmark markSize={32} />
            </a>
            <p>{label('دورات برمجة مسجّلة لطلاب المرحلة الثانوية.', 'Recorded programming lessons for secondary students.')}</p>
            <div className="mt-4">
              <PaymentBadges compact />
            </div>
          </div>
          <nav aria-label={label('تصفّح FAYQ', 'Explore FAYQ')}>
            <h2 className="mb-1.5 text-sm font-bold text-ink">{label('روابط سريعة', 'Quick links')}</h2>
            <ul className="[&_a]:flex [&_a]:min-h-[44px] [&_a]:w-fit [&_a]:items-center [&_a]:text-muted [&_a]:underline [&_a]:decoration-transparent [&_a]:underline-offset-4 [&_a]:transition-colors [&_a:hover]:text-primary-strong [&_a:hover]:decoration-current [&_a:focus-visible]:text-primary-strong [&_a:focus-visible]:decoration-current">
              <li><a href={publicHref('#/courses', lang)}>{t.navCourses}</a></li>
              <li><a href={publicHref('#/about', lang)}>{label('عن المنصة', 'About us')}</a></li>
              <li><a href={publicHref('#/support', lang)}>{label('تواصل معنا والمساعدة', 'Contact & Help')}</a></li>
            </ul>
          </nav>
          <nav aria-label={label('سياسات FAYQ', 'FAYQ policies')}>
            <h2 className="mb-1.5 text-sm font-bold text-ink">{label('السياسات', 'Policies')}</h2>
            <ul className="[&_a]:flex [&_a]:min-h-[44px] [&_a]:w-fit [&_a]:items-center [&_a]:text-muted [&_a]:underline [&_a]:decoration-transparent [&_a]:underline-offset-4 [&_a]:transition-colors [&_a:hover]:text-primary-strong [&_a:hover]:decoration-current [&_a:focus-visible]:text-primary-strong [&_a:focus-visible]:decoration-current">
              {([['terms', 'الشروط والأحكام', 'Terms & Conditions'], ['privacy', 'سياسة الخصوصية', 'Privacy Policy'], ['refunds', 'الاستبدال والاسترجاع', 'Refund Policy'], ['delivery', 'سياسة التوصيل', 'Delivery Policy']] as const).map(([id, ar, en]) => (
                <li key={id}><a href={publicHref(`#/${id}`, lang)}>{label(ar, en)}</a></li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border pt-5 text-xs font-medium text-muted sm:text-sm">
          <p className="text-ink/85">{t.slogan}</p>
          <p dir="ltr" className="tabular-nums">© {new Date().getFullYear()} FAYQ</p>
        </div>
      </Container>
    </footer>
  );
}
