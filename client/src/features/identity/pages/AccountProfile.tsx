import { useState } from 'react';
import { useAuth, type SafeUser } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { Notice } from '../../../components/ui/Notice';
import { FormActions } from '../../../components/ui/FormActions';
import { IconLock, IconShield } from '../../../components/ui/Icons';
import { Loading } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { localize, useTitleFocus } from '../components/IdentityForm';
import { AccountSettings } from './AccountSettings';

function formatDate(value: string, lang: string): string {
  try {
    return new Date(value).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return value;
  }
}

/**
 * Explicit profile/security destination (#/account/profile) inside the shared
 * account workspace. Display name/password only; login identifiers stay
 * read-only. Current-password verification and other-session revocation are
 * preserved by AccountSettings; recovery remains admin assistance.
 */
export function AccountProfile({ go }: { go: (route: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { status, user, lastAuthCode, logout, logoutAll } = useAuth();
  const titleRef = useTitleFocus();
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);

  if (status === 'loading') {
    return (
      <main id="main">
        <section className="py-10">
          <Container>
            <Loading text={t.authChecking} />
          </Container>
        </section>
      </main>
    );
  }

  if (status === 'anonymous' || !user) {
    return (
      <main id="main">
        <section className="py-10">
          <Container>
            <Card elevated className="mx-auto max-w-[560px] rounded-2xl !p-6 text-start">
              <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
                {ar ? 'الملف والأمان' : 'Profile & security'}
              </h1>
              <div className="mt-4">
                <Notice kind="info">
                  {lastAuthCode === 'SESSION_EXPIRED' ? t.sessionExpiredNotice : t.needLogin}
                </Notice>
              </div>
              <FormActions>
                <Button variant="primary" onClick={() => go('#/login')}>
                  {t.navLogin}
                </Button>
              </FormActions>
            </Card>
          </Container>
        </section>
      </main>
    );
  }

  const person: SafeUser = user;

  async function doLogout(): Promise<void> {
    if (busy) return;
    setBusy(true);
    const code = await logout();
    setMessage(
      code
        ? { kind: 'error', text: localize(t, code) }
        : { kind: 'success', text: t.successLogout },
    );
    setBusy(false);
  }

  async function doLogoutAll(): Promise<void> {
    if (busy) return;
    setBusy(true);
    const code = await logoutAll();
    setMessage(
      code
        ? { kind: 'error', text: localize(t, code) }
        : { kind: 'success', text: t.successLogoutAll },
    );
    setBusy(false);
  }

  return (
    <main id="main" className="py-6 md:py-8">
      <Container>
        <Card elevated className="mx-auto max-w-2xl rounded-2xl !p-5 text-start sm:!p-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-primary/30 bg-primary/15 text-primary-strong">
              <IconShield size={18} />
            </span>
            <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-extrabold text-ink sm:text-3xl">
              {ar ? 'الملف والأمان' : 'Profile & security'}
            </h1>
          </div>

          <div className="mt-4">
            <Notice kind={message?.kind ?? 'success'}>{message?.text ?? null}</Notice>
          </div>

          <dl className="mb-4 divide-y divide-border/70 rounded-control border border-border bg-field px-4">
            <div className="grid grid-cols-[140px_1fr] gap-3 py-3 max-sm:grid-cols-1 max-sm:gap-1">
              <dt className="text-sm font-semibold text-muted">{t.fieldName}</dt>
              <dd className="m-0 font-bold text-ink [overflow-wrap:anywhere]">{person.displayName}</dd>
            </div>
            <div className="grid grid-cols-[140px_1fr] gap-3 py-3 max-sm:grid-cols-1 max-sm:gap-1">
              <dt className="text-sm font-semibold text-muted">{t.fieldEmail}</dt>
              <dd className="m-0 font-semibold text-ink [overflow-wrap:anywhere]" dir="ltr">
                {person.email}
              </dd>
            </div>
            <div className="grid grid-cols-[140px_1fr] gap-3 py-3 max-sm:grid-cols-1 max-sm:gap-1">
              <dt className="text-sm font-semibold text-muted">{t.fieldPhone}</dt>
              <dd className="m-0 font-semibold text-ink [overflow-wrap:anywhere]" dir="ltr">
                {person.phone}
              </dd>
            </div>
            <div className="grid grid-cols-[140px_1fr] gap-3 py-3 max-sm:grid-cols-1 max-sm:gap-1">
              <dt className="text-sm font-semibold text-muted">{t.accountRole}</dt>
              <dd className="m-0 font-semibold text-ink [overflow-wrap:anywhere]">
                {person.role === 'ADMIN' ? t.roleAdmin : t.roleStudent}
              </dd>
            </div>
            <div className="grid grid-cols-[140px_1fr] gap-3 py-3 max-sm:grid-cols-1 max-sm:gap-1">
              <dt className="text-sm font-semibold text-muted">{t.accountSince}</dt>
              <dd className="m-0 font-semibold text-ink [overflow-wrap:anywhere]">
                {formatDate(person.createdAt, lang)}
              </dd>
            </div>
          </dl>

          <p className="flex items-start gap-2 text-sm text-muted">
            <IconLock size={15} className="mt-1 shrink-0 text-muted" />
            <span>
              {ar
                ? 'البريد الإلكتروني ورقم الموبايل للعرض بس ومش بيتعدلوا من هنا. ولو نسيت كلمة المرور، تواصل مع فريق الدعم وهنساعدك.'
                : 'Email and phone are read-only. Password recovery requires admin assistance.'}
            </span>
          </p>

          <AccountSettings key={person.id} displayName={person.displayName} />

          <FormActions>
            <Button variant="secondary" onClick={() => void doLogout()} disabled={busy}>
              {t.logout}
            </Button>
            <Button variant="secondary" onClick={() => setConfirmLogoutAll(true)} disabled={busy}>
              {t.logoutAll}
            </Button>
          </FormActions>
        </Card>
      </Container>
      <ConfirmDialog
        open={confirmLogoutAll}
        title={t.logoutAll}
        body={
          ar
            ? 'هيتم تسجيل خروجك من كل الأجهزة التانية المفتوحة دلوقتي. متأكد؟'
            : 'This will sign you out from all active devices. Continue?'
        }
        confirmLabel={t.logoutAll}
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onConfirm={() => {
          setConfirmLogoutAll(false);
          void doLogoutAll();
        }}
        onCancel={() => setConfirmLogoutAll(false)}
      />
    </main>
  );
}
