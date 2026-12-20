import { Component, createRef, type ReactNode } from 'react';
import { publicHref } from '../../seo/paths';
import type { Lang } from '../../i18n';
import { Container } from './Card';
import { Button } from './Button';

interface Props {
  children: ReactNode;
  lang: Lang;
  onReload: () => void;
  /** Render a compact non-landmark fallback for chrome elements like Header. */
  compact?: boolean;
}

function sanitizeErrorMessage(message: unknown): string {
  const raw = typeof message === 'string' ? message : '';
  return raw.replace(/[\r\n\t\x00-\x1F\x7F]+/g, ' ').trim().slice(0, 200);
}

/** Keep navigation usable if a lazy page fails, without automatic reloads. */
export class PageErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };
  private heading = createRef<HTMLHeadingElement>();

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error): void {
    const safeName = sanitizeErrorMessage(error?.name) || 'Error';
    const safeMessage = sanitizeErrorMessage(error?.message);
    console.error('PageErrorBoundary caught error', { name: safeName, message: safeMessage });
    this.heading.current?.focus();
  }

  private reset = (): void => {
    this.setState({ failed: false });
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const ar = this.props.lang === 'ar';
    const homeHref = publicHref('#/', this.props.lang);

    if (this.props.compact) {
      return (
        <header className="site-header" role="alert">
          <Container>
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <p className="text-sm font-bold text-ink">
                {ar ? 'تعذّر عرض شريط التنقل.' : 'Navigation bar could not be displayed.'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={this.reset}>
                  {ar ? 'حاول مجددًا' : 'Try again'}
                </Button>
                <a
                  href={homeHref}
                  onClick={this.reset}
                  className="inline-flex min-h-[44px] items-center rounded-control border border-border-strong bg-surface px-3.5 text-sm font-bold text-ink no-underline hover:bg-interactive"
                >
                  {ar ? 'الرئيسية' : 'Go home'}
                </a>
                <Button size="sm" onClick={this.props.onReload}>
                  {ar ? 'إعادة تحميل الصفحة' : 'Reload page'}
                </Button>
              </div>
            </div>
          </Container>
        </header>
      );
    }

    return (
      <main id="main" className="py-8">
        <Container>
          <h1 ref={this.heading} tabIndex={-1} className="mb-3 text-2xl font-semibold">
            {ar ? 'تعذّر فتح الصفحة' : 'Could not open this page'}
          </h1>
          <p role="alert" className="mb-4 text-muted">
            {ar
              ? 'قد تكون نسخة الموقع تغيّرت أو انقطع الاتصال. أعد تحميل الصفحة للمحاولة مجددًا. قد تفقد التعديلات غير المحفوظة.'
              : 'The site may have updated or the connection was interrupted. Reload to try again. Unsaved changes may be lost.'}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={this.props.onReload}>
              {ar ? 'إعادة تحميل الصفحة' : 'Reload page'}
            </Button>
            <Button variant="secondary" onClick={this.reset}>
              {ar ? 'إعادة المحاولة' : 'Try again'}
            </Button>
            <a
              href={homeHref}
              onClick={this.reset}
              className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-border-strong bg-surface px-4 py-2 text-sm font-bold text-ink no-underline transition-colors hover:bg-interactive"
            >
              {ar ? 'العودة للرئيسية' : 'Go home'}
            </a>
          </div>
        </Container>
      </main>
    );
  }
}
