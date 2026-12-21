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
import { loginHashWithReturn } from '../loginReturn';
import { AccountSettings } from './AccountSettings';

function formatDate(value: string, lang: string): string {
  try {
    return new Date(value).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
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
                <Button
                  variant="primary"
                  onClick={() => go(loginHashWithReturn('#/account/profile', lastAuthCode === 'SESSION_EXPIRED'))}
                >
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
    <main id="main" className="py-4 md:py-8">
      <Container>
        <div className="mx-auto max-w-2xl space-y-5 text-start">
          {/* Card 1: Read-only account identity */}
          <Card elevated className="rounded-2xl !p-4 sm:!p-6">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-primary/30 bg-primary/15 text-primary-strong">
                <IconShield size={18} />
              </span>
              <h1 ref={titleRef} tabIndex={-1} className="text-xl font-extrabold text-ink sm:text-3xl">
                {ar ? 'الملف والأمان' : 'Profile & security'}
              </h1>
            </div>

            {message ? (
              <div className="mt-4">
                <Notice kind={message.kind}>{message.text}</Notice>
              </div>
            ) : null}

            <dl className="mt-4 divide-y divide-border/70 rounded-control border border-border bg-field px-3.5 sm:px-4">
              <div className="grid grid-cols-1 gap-0.5 py-2.5 sm:grid-cols-[150px_1fr] sm:gap-3 sm:py-3">
                <dt className="text-xs font-semibold text-ink/70 sm:text-sm">{t.fieldName}</dt>
                <dd className="m-0 text-sm font-bold text-ink [overflow-wrap:anywhere] sm:text-base">{person.displayName}</dd>
              </div>
              <div className="grid grid-cols-1 gap-0.5 py-2.5 sm:grid-cols-[150px_1fr] sm:gap-3 sm:py-3">
                <dt className="text-xs font-semibold text-ink/70 sm:text-sm">{t.fieldEmail}</dt>
                <dd className="m-0 text-sm font-semibold text-ink [overflow-wrap:anywhere] sm:text-base">
                  <span dir="ltr" className="inline-block">{person.email}</span>
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-0.5 py-2.5 sm:grid-cols-[150px_1fr] sm:gap-3 sm:py-3">
                <dt className="text-xs font-semibold text-ink/70 sm:text-sm">{t.fieldPhone}</dt>
                <dd className="m-0 text-sm font-semibold text-ink [overflow-wrap:anywhere] sm:text-base">
                  <span dir="ltr" className="inline-block tabular-nums">{person.phone}</span>
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-0.5 py-2.5 sm:grid-cols-[150px_1fr] sm:gap-3 sm:py-3">
                <dt className="text-xs font-semibold text-ink/70 sm:text-sm">{t.accountRole}</dt>
                <dd className="m-0 text-sm font-semibold text-ink [overflow-wrap:anywhere] sm:text-base">
                  {person.role === 'ADMIN' ? t.roleAdmin : t.roleStudent}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-0.5 py-2.5 sm:grid-cols-[150px_1fr] sm:gap-3 sm:py-3">
                <dt className="text-xs font-semibold text-ink/70 sm:text-sm">{t.accountSince}</dt>
                <dd className="m-0 text-sm font-semibold text-ink [overflow-wrap:anywhere] sm:text-base">
                  {formatDate(person.createdAt, lang)}
                </dd>
              </div>
            </dl>

            <p className="mt-3.5 flex items-start gap-2.5 rounded-control border border-border bg-field/70 px-3.5 py-2.5 text-xs leading-relaxed text-ink/90 sm:text-sm">
              <IconLock size={15} className="mt-0.5 shrink-0 text-primary-strong" />
              <span>
                {person.role === 'ADMIN'
                  ? ar
                    ? 'البريد الإلكتروني ورقم الهاتف للعرض فقط ولا يمكن تعديلهما من هنا. لتحديث هذه البيانات أو استعادة كلمة المرور، تواصل مع فريق الدعم.'
                    : 'Email and phone are read-only. Contact support to update them or recover your password.'
                  : ar
                    ? 'الاسم والبريد الإلكتروني ورقم الهاتف للعرض فقط ولا يمكن تعديلها من هنا. لتحديث هذه البيانات أو استعادة كلمة المرور، تواصل مع فريق الدعم.'
                    : 'Name, email, and phone are read-only. Contact support to update them or recover your password.'}
              </span>
            </p>
          </Card>

          {/* Cards 2 & 3: Security & Student Details */}
          <AccountSettings key={person.id} displayName={person.displayName} />

          {/* Card 4: Sessions & Sign out */}
          <Card className="rounded-2xl border-error-fg/25 !p-4 sm:!p-6">
            <h2 className="text-base font-extrabold text-ink">
              {ar ? 'إدارة الجلسات وتسجيل الخروج' : 'Sessions & sign out'}
            </h2>
            <p className="mt-1 text-sm text-ink/75">
              {ar
                ? 'يؤدي تسجيل الخروج من جميع الأجهزة إلى إنهاء كل الجلسات النشطة فورًا.'
                : 'Signing out everywhere ends all active sessions across your devices immediately.'}
            </p>
            <FormActions className="mt-4">
              <Button variant="secondary" onClick={() => void doLogout()} disabled={busy}>
                {t.logout}
              </Button>
              <Button
                variant="secondary"
                className="!border-error-fg/45 !text-error-fg hover:!bg-error-bg/40"
                onClick={() => setConfirmLogoutAll(true)}
                disabled={busy}
              >
                {t.logoutAll}
              </Button>
            </FormActions>
          </Card>
        </div>
      </Container>
      <ConfirmDialog
        open={confirmLogoutAll}
        title={t.logoutAll}
        body={
          ar
            ? 'سيتم تسجيل خروجك من جميع الأجهزة النشطة حاليًا. هل تريد المتابعة؟'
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
