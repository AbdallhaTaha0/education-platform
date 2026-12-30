import { useEffect, useState } from 'react';
import { IconAlert, IconCheck, IconClose } from './Icons';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'fayq_a2hs_dismissed';

function isDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return true;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/i.test(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
}

export function MobileExperienceBanners({ lang }: { lang: 'ar' | 'en' }): JSX.Element | null {
  const ar = lang === 'ar';
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );
  const [reconnected, setReconnected] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    setDismissed(isDismissed());
    if (!isStandaloneMode() && isIosSafari()) {
      setShowIosHint(true);
    }

    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const onOffline = () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      setReconnected(false);
      setOffline(true);
    };
    const onOnline = () => {
      setOffline(false);
      setReconnected(true);
      reconnectTimer = setTimeout(() => setReconnected(false), 3000);
    };
    const onBeforeInstall = (event: Event) => {
      if (isStandaloneMode()) return;
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  function dismissInstall(): void {
    setDismissed(true);
    setInstallPrompt(null);
    setShowIosHint(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  }

  async function triggerInstall(): Promise<void> {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        dismissInstall();
      } else {
        setInstallPrompt(null);
      }
    } catch {
      setInstallPrompt(null);
    }
  }

  const onOfferPage =
    typeof window !== 'undefined' &&
    (/^\/(ar|en)\/courses\/[^/]+/.test(window.location.pathname) ||
      /^#\/courses\/[^/]+/.test(window.location.hash));
  const showInstall = !dismissed && !onOfferPage && (installPrompt !== null || showIosHint);
  if (!offline && !reconnected && !showInstall) return null;

  return (
    <>
      {offline || reconnected ? (
      <div className="mx-auto w-full max-w-content space-y-2 px-4 pt-3 sm:px-6">
        {offline ? (
        <div
          role="alert"
          data-testid="network-offline-banner"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-card border border-error-fg/55 bg-error-bg px-4 py-2.5 text-xs font-bold text-error-fg sm:text-sm"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <IconAlert size={17} className="mt-0.5 shrink-0" />
            <span className="min-w-0">
              {ar
                ? 'انقطع الاتصال بالإنترنت — الصفحة المفتوحة وبياناتك اللي كتبتها محفوظة. أول ما يرجع النت جرّب تاني.'
                : 'You are offline — this page and your unsaved form input stay intact until connection returns.'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full border border-error-fg/35 bg-surface/60 px-2.5 py-1 text-[11px] font-bold">
              {ar ? 'جاري انتظار عودة الاتصال…' : 'Waiting to reconnect…'}
            </span>
            <button
              type="button"
              onClick={() => {
                if (typeof navigator !== 'undefined' && navigator.onLine) {
                  setOffline(false);
                  setReconnected(true);
                }
              }}
              className="min-h-[44px] cursor-pointer rounded-control border border-error-fg/50 bg-surface px-3.5 py-1 text-xs font-extrabold text-error-fg transition-colors hover:bg-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            >
              {ar ? 'جرّب التحديث' : 'Retry'}
            </button>
          </div>
        </div>
      ) : null}

      {!offline && reconnected ? (
        <div
          role="status"
          data-testid="network-reconnected-banner"
          className="flex items-center gap-2 rounded-card border border-success-fg/50 bg-success-bg px-4 py-2 text-xs font-bold text-success-fg sm:text-sm"
        >
          <IconCheck size={16} className="shrink-0" />
          <span>{ar ? 'رجع الاتصال بالإنترنت.' : 'Back online.'}</span>
        </div>
      ) : null}
      </div>
      ) : null}

      {showInstall ? (
        <div
          role="region"
          aria-label={ar ? 'تثبيت تطبيق FAYQ' : 'Install FAYQ app'}
          data-testid="mobile-install-banner"
          className="fixed inset-x-3 bottom-[calc(98px+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-[440px] flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-primary/40 bg-elevated/95 px-4 py-2.5 text-xs text-ink shadow-lift backdrop-blur-md sm:text-sm md:hidden"
        >
          <p className="min-w-0 flex-1 font-semibold">
            {installPrompt
              ? ar
                ? 'أضف منصة FAYQ للشاشة الرئيسية عشان تفتح دروسك أسرع زي التطبيق.'
                : 'Add FAYQ to your Home Screen for a faster, full-screen study experience.'
              : ar
                ? 'أضف FAYQ للشاشة الرئيسية: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية».'
                : 'Add FAYQ to your Home Screen: tap Share then "Add to Home Screen".'}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            {installPrompt ? (
              <button
                type="button"
                onClick={() => void triggerInstall()}
                className="min-h-[44px] cursor-pointer rounded-control bg-primary px-3.5 py-2 text-xs font-extrabold text-primary-ink transition-colors hover:bg-primary-hover"
              >
                {ar ? 'تثبيت' : 'Install'}
              </button>
            ) : null}
            <button
              type="button"
              aria-label={ar ? 'إغلاق' : 'Dismiss'}
              onClick={dismissInstall}
              className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-control border border-border bg-surface text-muted hover:text-ink"
            >
              <IconClose size={14} />
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
