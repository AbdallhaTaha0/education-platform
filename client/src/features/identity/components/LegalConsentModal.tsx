import { useEffect, useRef, useState } from 'react';
import { apiFetch, useAuth } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { IconShield } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useModalKeyboard } from '../../../components/ui/useModalKeyboard';
import { useLang } from '../../../i18n';
import { publicHref } from '../../../seo/paths';
import { publishedPolicy } from '../pages/HelpPages';
import { clearLegalConsentCookie, saveLegalConsentCookie } from '../consent';

interface LegalConsentModalProps {
  open: boolean;
  onAccepted: () => Promise<void> | void;
  onSignedOut?: () => void;
}

export function LegalConsentModal({ open, onAccepted, onSignedOut }: LegalConsentModalProps): JSX.Element | null {
  const { lang } = useLang();
  const { logout } = useAuth();
  const ar = lang === 'ar';
  const [privacyChecked, setPrivacyChecked] = useState(false);
  const [termsChecked, setTermsChecked] = useState(false);
  const [refundsChecked, setRefundsChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'accept' | 'logout' | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const allChecked = privacyChecked && termsChecked && refundsChecked;
  const someChecked = privacyChecked || termsChecked || refundsChecked;
  const policy = publishedPolicy('privacy', ar);

  useModalKeyboard(open, () => undefined, dialogRef, { closeOnEscape: false });

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someChecked && !allChecked;
    }
  }, [someChecked, allChecked]);

  if (!open) return null;

  function toggleAll(checked: boolean): void {
    setPrivacyChecked(checked);
    setTermsChecked(checked);
    setRefundsChecked(checked);
  }

  async function handleAccept(): Promise<void> {
    if (!allChecked || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/auth/accept-legal', { method: 'POST' });
      saveLegalConsentCookie();
      await onAccepted();
    } catch {
      setError('accept');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const code = await logout();
      if (code) {
        setError('logout');
        return;
      }
      clearLegalConsentCookie();
      onSignedOut?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fayq-fade-in fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-consent-title"
    >
      <div className="fayq-pop-in flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-card border border-border-strong bg-elevated text-start shadow-lift">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4 sm:px-6">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/15 text-primary-strong">
            <IconShield size={20} />
          </span>
          <div>
            <h2
              id="legal-consent-title"
              data-dialog-initial
              tabIndex={-1}
              className="text-lg font-extrabold text-ink sm:text-xl"
            >
              {ar ? 'سياسة الخصوصية والشروط والأحكام' : 'Privacy Policy & Terms'}
            </h2>
            <p className="text-xs text-muted sm:text-sm">
              {ar
                ? 'مرحبًا بك في FAYQ! للمتابعة إلى حسابك، يرجى مراجعة سياسة الخصوصية والموافقة على السياسات التالية.'
                : 'Welcome to FAYQ! To continue to your account, please review our Privacy Policy and accept the terms below.'}
            </p>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          {policy ? (
            <div className="max-h-56 space-y-3 overflow-y-auto rounded-control border border-border bg-field p-4 text-xs leading-relaxed text-muted sm:text-sm">
              <p className="font-semibold text-ink">{policy.intro}</p>
              {policy.sections.map((section) => (
                <div key={section.heading} className="space-y-1">
                  <h3 className="font-bold text-ink">{section.heading}</h3>
                  <ul className="list-disc space-y-1 ps-5">
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}

          <div className="space-y-2.5">
            <label className="flex cursor-pointer items-center gap-3 rounded-control border border-primary/35 bg-primary/10 px-3.5 py-2.5 text-sm font-extrabold text-ink">
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allChecked}
                onChange={(e) => toggleAll(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-primary"
              />
              <span>{ar ? 'تحديد الكل' : 'Select all'}</span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-control border border-border bg-surface px-3.5 py-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={privacyChecked}
                onChange={(e) => setPrivacyChecked(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-primary"
              />
              <span>
                {ar ? 'أوافق على ' : 'I agree to the '}
                <a
                  href={publicHref('#/privacy', lang)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-primary-strong underline underline-offset-4"
                >
                  {ar ? 'سياسة الخصوصية' : 'Privacy Policy'}
                </a>
                .
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-control border border-border bg-surface px-3.5 py-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={termsChecked}
                onChange={(e) => setTermsChecked(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-primary"
              />
              <span>
                {ar ? 'أوافق على ' : 'I agree to the '}
                <a
                  href={publicHref('#/terms', lang)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-primary-strong underline underline-offset-4"
                >
                  {ar ? 'الشروط والأحكام' : 'Terms & Conditions'}
                </a>
                .
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-control border border-border bg-surface px-3.5 py-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={refundsChecked}
                onChange={(e) => setRefundsChecked(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-primary"
              />
              <span>
                {ar ? 'اطلعت على ' : 'I have read the '}
                <a
                  href={publicHref('#/refunds', lang)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-primary-strong underline underline-offset-4"
                >
                  {ar ? 'سياسة الاستبدال والاسترجاع' : 'Return & Refund Policy'}
                </a>
                .
              </span>
            </label>
          </div>

          <p className="text-xs leading-relaxed text-muted">
            {ar
              ? 'بالموافقة يتم حفظ موافقتك على حسابك وحفظ ملف تعريف ارتباط (Cookie) على متصفحك لتوثيق موافقتك على سياسة الخصوصية والشروط والأحكام.'
              : 'By accepting, your consent is saved on your account and a cookie is stored in your browser to record your agreement.'}
          </p>
          {error ? (
            <Notice kind="error">
              {error === 'logout'
                ? ar
                  ? 'تعذّر تسجيل الخروج حاليًا. يرجى المحاولة مرة أخرى.'
                  : 'Could not sign out right now. Please try again.'
                : ar
                  ? 'تعذّر حفظ الموافقة حاليًا. يرجى المحاولة مرة أخرى.'
                  : 'Could not save your consent right now. Please try again.'}
            </Notice>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3.5 sm:px-6">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void handleSignOut()}>
            {ar ? 'تسجيل الخروج / تبديل الحساب' : 'Sign out / Switch account'}
          </Button>
          <Button type="button" variant="primary" disabled={!allChecked || busy} onClick={() => void handleAccept()}>
            {busy
              ? ar
                ? 'جاري الحفظ…'
                : 'Saving…'
              : ar
                ? 'موافقة ومتابعة'
                : 'Accept & Continue'}
          </Button>
        </div>
      </div>
    </div>
  );
}
