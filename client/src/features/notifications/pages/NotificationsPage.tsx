import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { Container, Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import {
  IconArrowEnd,
  IconArrowStart,
  IconBell,
  IconCheck,
  IconClock,
  IconInfo,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { NotificationsSkeleton } from '../../../components/ui/Skeletons';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { unreadCountLabel } from '../components/NotificationEntry';
import { useNotifications } from '../context';
import { notificationHref } from '../inbox';
import { PaginatedCollection } from '../../../components/ui/Pagination';

export function NotificationsPage(): JSX.Element {
  const { status, user, lastAuthCode } = useAuth();
  const { t, lang } = useLang();
  const { store, state, connection } = useNotifications();
  const heading = useRef<HTMLHeadingElement>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [category, setCategory] = useState<'all' | 'recharges' | 'essays' | 'wallet' | 'other'>('all');
  const isAdmin = user?.role === 'ADMIN';
  const adminCategoryOf = (type: string): 'recharges' | 'essays' | 'other' =>
    type === 'RECHARGE_SUBMITTED'
      ? 'recharges'
      : type === 'ASSESSMENT_SUBMITTED' || type === 'ASSESSMENT_RESUBMITTED'
        ? 'essays'
        : 'other';
  const rechargeCount = isAdmin
    ? state.items.filter((item) => adminCategoryOf(item.type) === 'recharges').length
    : 0;
  const essayCount = state.items.filter(
    (item) =>
      item.type === 'ASSESSMENT_SUBMITTED' ||
      item.type === 'ASSESSMENT_RESUBMITTED' ||
      (!isAdmin && (item.type === 'ASSESSMENT_APPROVED' || item.type === 'ASSESSMENT_REJECTED')),
  ).length;
  const otherAdminCount = isAdmin
    ? state.items.filter((item) => adminCategoryOf(item.type) === 'other').length
    : 0;
  const visibleItems = state.items.filter((item) => {
    if (category === 'recharges') {
      return adminCategoryOf(item.type) === 'recharges';
    }
    if (category === 'essays') {
      return isAdmin
        ? adminCategoryOf(item.type) === 'essays'
        : item.type === 'ASSESSMENT_APPROVED' || item.type === 'ASSESSMENT_REJECTED';
    }
    if (category === 'other') {
      return adminCategoryOf(item.type) === 'other';
    }
    if (category === 'wallet') {
      return (
        item.type === 'RECHARGE_SUBMITTED' ||
        item.type === 'RECHARGE_APPROVED' ||
        item.type === 'RECHARGE_REJECTED'
      );
    }
    return true;
  });
  useEffect(() => {
    heading.current?.focus();
  }, [status]);
  useEffect(() => {
    if (status !== 'authenticated') return;
    store.open(true);
    return () => store.close();
  }, [status, store]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const number = new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  });
  const busy = state.busy !== null;
  return (
    <main id="main" className="py-8 md:py-12">
      <Container>
        <div className="mx-auto max-w-4xl">
          <div className="mb-8 flex items-start gap-4">
            <span
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-card border border-border bg-interactive text-primary-strong"
            >
              <IconBell size={22} />
            </span>
            <div>
              <h1 ref={heading} tabIndex={-1} className="page-title text-ink">
                {t.navNotifications}
              </h1>
              <p className="mt-2 text-muted">
                {user?.role === 'ADMIN'
                  ? lang === 'ar'
                    ? 'جميع تنبيهات إدارة المنصة التي تحتاج إلى متابعتك في مكان واحد.'
                    : 'Platform administration updates that need your attention, in one place.'
                  : t.notificationsSubtitle}
              </p>
            </div>
          </div>
          {status === 'loading' ? (
            <Loading text={t.loading} />
          ) : status !== 'authenticated' ? (
            <Card>
              <p className="mb-4 text-ink">{t.notificationsSignIn}</p>
              <FormActions className="mt-0">
                <a
                  href={loginHashWithReturn('#/notifications', lastAuthCode === 'SESSION_EXPIRED')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-6 font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
                >
                  <span>{t.navLogin}</span>
                  <IconArrowEnd size={16} />
                </a>
              </FormActions>
            </Card>
          ) : (
            <>
              {!online ? <Notice kind="pending">{t.notificationsOffline}</Notice> : null}
              <p className="sr-only" data-testid="notification-connection">
                {connection === 'connected'
                  ? t.notificationsConnected
                  : connection === 'connecting'
                    ? t.notificationsConnecting
                    : t.notificationsDisconnected}
              </p>
              <Card className="mb-6 rounded-2xl border-border bg-surface !p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-muted">
                      {t.notificationsUnreadHeading}
                    </p>
                    <p
                      className="mt-1 text-3xl font-extrabold tabular-nums text-primary-strong"
                      data-testid="notification-unread-count"
                    >
                      <bdi>
                        {state.countError || state.unreadCount === null
                          ? '—'
                          : number.format(state.unreadCount)}
                      </bdi>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <Button
                      variant="secondary"
                      disabled={state.loading || busy}
                      onClick={() => void store.refresh()}
                    >
                      {state.loading && state.loaded
                        ? t.notificationsRefreshing
                        : t.notificationsRefresh}
                    </Button>
                    {state.unreadCount !== 0 ? (
                      <Button
                        disabled={
                          !state.loaded ||
                          busy ||
                          state.loading ||
                          state.unreadCount === null
                        }
                        disabledReason={
                          busy || state.loading || !state.loaded
                            ? undefined
                            : {
                                ar: 'لا توجد إشعارات غير مقروءة.',
                                en: 'There are no unread notifications.',
                              }
                        }
                        onClick={() => void store.readAll()}
                      >
                        <IconCheck size={16} />
                        <span>{state.busy === 'all' ? t.notificationsSaving : t.notificationsMarkAll}</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div
                  className="mt-4 flex flex-wrap gap-2 border-t border-border/70 pt-4"
                  role="group"
                  aria-label={t.notificationsFilter}
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    data-notification-filter
                    aria-pressed={!state.unreadOnly && category === 'all'}
                    disabled={busy}
                    onClick={() => {
                      setCategory('all');
                      store.setFilter(false);
                    }}
                    className={!state.unreadOnly && category === 'all' ? 'border-primary-strong bg-selected text-primary-strong' : ''}
                  >
                    {!state.unreadOnly && category === 'all' ? <IconCheck size={15} /> : null}
                    <span>{t.notificationsAll}</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    data-notification-filter
                    aria-pressed={state.unreadOnly && category === 'all'}
                    disabled={busy}
                    onClick={() => {
                      setCategory('all');
                      store.setFilter(true);
                    }}
                    className={state.unreadOnly && category === 'all' ? 'border-primary-strong bg-selected text-primary-strong' : ''}
                  >
                    {state.unreadOnly && category === 'all' ? <IconCheck size={15} /> : null}
                    <span>{lang === 'ar' ? 'غير مقروء' : t.notificationsUnread}</span>
                  </Button>
                  {isAdmin ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      data-testid="notification-filter-recharges"
                      aria-pressed={category === 'recharges'}
                      disabled={busy}
                      onClick={() => {
                        setCategory((prev) => (prev === 'recharges' ? 'all' : 'recharges'));
                      }}
                      className={category === 'recharges' ? 'border-primary-strong bg-selected text-primary-strong' : ''}
                    >
                      {category === 'recharges' ? <IconCheck size={15} /> : null}
                      <span>{lang === 'ar' ? 'طلبات الشحن' : 'Recharge requests'}</span>
                      {rechargeCount > 0 ? (
                        <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-strong">
                          {number.format(rechargeCount)}
                        </span>
                      ) : null}
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="notification-filter-essays"
                    aria-pressed={category === 'essays'}
                    disabled={busy}
                    onClick={() => {
                      setCategory((prev) => (prev === 'essays' ? 'all' : 'essays'));
                    }}
                    className={category === 'essays' ? 'border-primary-strong bg-selected text-primary-strong' : ''}
                  >
                    {category === 'essays' ? <IconCheck size={15} /> : null}
                    <span>
                      {isAdmin
                        ? lang === 'ar'
                          ? 'واجبات للتصحيح'
                          : 'Assignments to assess'
                        : lang === 'ar'
                          ? 'الواجبات'
                          : 'Assignments'}
                    </span>
                    {essayCount > 0 ? (
                      <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-strong">
                        {number.format(essayCount)}
                      </span>
                    ) : null}
                  </Button>
                  {isAdmin && otherAdminCount > 0 ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      data-testid="notification-filter-other"
                      aria-pressed={category === 'other'}
                      disabled={busy}
                      onClick={() => {
                        setCategory((prev) => (prev === 'other' ? 'all' : 'other'));
                      }}
                      className={category === 'other' ? 'border-primary-strong bg-selected text-primary-strong' : ''}
                    >
                      {category === 'other' ? <IconCheck size={15} /> : null}
                      <span>{lang === 'ar' ? 'تنبيهات أخرى' : 'Other updates'}</span>
                      <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-strong">
                        {number.format(otherAdminCount)}
                      </span>
                    </Button>
                  ) : null}
                  {!isAdmin ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      data-testid="notification-filter-wallet"
                      aria-pressed={category === 'wallet'}
                      disabled={busy}
                      onClick={() => {
                        setCategory((prev) => (prev === 'wallet' ? 'all' : 'wallet'));
                      }}
                      className={category === 'wallet' ? 'border-primary-strong bg-selected text-primary-strong' : ''}
                    >
                      {category === 'wallet' ? <IconCheck size={15} /> : null}
                      <span>{lang === 'ar' ? 'المحفظة' : 'Wallet'}</span>
                    </Button>
                  ) : null}
                </div>
              </Card>
              {state.actionError ? <Notice kind="error" inline>{t.notificationsSaveError}</Notice> : null}
              {state.error || state.countError ? (
                <Notice kind="error" inline>
                  <div>
                    <p>{t.notificationsLoadError}</p>
                    <Button
                      variant="secondary"
                      className="mt-3"
                      disabled={state.loading || busy}
                      onClick={() => void store.refresh()}
                    >
                      {lang === 'ar' ? 'إعادة المحاولة' : t.retry}
                    </Button>
                  </div>
                </Notice>
              ) : null}
              <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {state.loaded &&
                !state.loading &&
                !busy &&
                !state.countError &&
                state.unreadCount !== null
                  ? unreadCountLabel(
                      state.unreadCount,
                      t.notificationsUnreadCount,
                      lang,
                      number.format(state.unreadCount),
                    )
                  : ''}
              </p>
              {state.loading && !state.loaded ? <NotificationsSkeleton label={t.notificationsLoading} /> : null}
              {state.loaded && visibleItems.length === 0 && !state.error ? (
                <Card className="py-12 text-center">
                  <span
                    aria-hidden="true"
                    className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-border bg-elevated text-muted"
                  >
                    <IconBell size={22} />
                  </span>
                  <h2 className="section-title text-ink">
                    {category !== 'all'
                      ? lang === 'ar'
                        ? 'لا توجد إشعارات في هذا التصنيف حاليًا'
                        : 'No notifications in this category right now'
                      : state.unreadOnly
                        ? t.notificationsEmptyUnread
                        : t.notificationsEmpty}
                  </h2>
                  <p className="mt-2 text-muted">
                    {category !== 'all'
                      ? lang === 'ar'
                        ? 'يمكنك العودة لعرض جميع الإشعارات من عامل التصفية أعلاه.'
                        : 'You can switch back to All notifications using the filter above.'
                      : state.unreadOnly && lang === 'ar'
                        ? 'تمت قراءة جميع إشعاراتك. يمكنك عرض الكل من عامل التصفية أعلاه.'
                        : t.notificationsEmptyBody}
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                    {category !== 'all' || state.unreadOnly ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setCategory('all');
                          if (state.unreadOnly) store.setFilter(false);
                        }}
                      >
                        {lang === 'ar' ? 'عرض جميع الإشعارات' : 'Show all notifications'}
                      </Button>
                    ) : null}
                    <a
                      className={
                        category === 'all' && !state.unreadOnly
                          ? 'inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover'
                          : 'inline-flex min-h-[44px] items-center gap-2 rounded-control border border-border-strong bg-elevated px-4 py-2 text-sm font-bold text-ink no-underline transition-colors hover:border-primary-strong hover:bg-interactive'
                      }
                      href={isAdmin ? '#/admin/summary' : '#/dashboard'}
                    >
                      <IconArrowStart size={16} />
                      <span>
                        {isAdmin
                          ? lang === 'ar'
                            ? 'العودة إلى لوحة الإدارة'
                            : 'Return to Admin overview'
                          : lang === 'ar'
                            ? 'العودة إلى دوراتي'
                            : 'Return to My learning'}
                      </span>
                    </a>
                  </div>
                </Card>
              ) : null}
              <PaginatedCollection as="ul" id="notifications" resetKey={`${String(state.unreadOnly)}:${category}`} disabled={state.loading || state.loadingMore || busy}
                className="space-y-3.5"
              >
                {visibleItems.map((item) => {
                  const href = notificationHref(item);
                  const title = lang === 'ar' ? item.titleAr : item.titleEn;
                  const body = lang === 'ar' ? item.bodyAr : item.bodyEn;
                  const read = item.readAt !== null;
                  return (
                    <li
                      key={item.id}
                      data-testid="notification-item"
                      data-notification-id={item.id}
                    >
                      <Card
                        className={
                          !read
                            ? 'rounded-2xl border-primary-strong/45 bg-selected/60 !p-5 transition-colors'
                            : 'rounded-2xl border-border bg-surface !p-5 transition-colors hover:border-border-strong'
                        }
                      >
                        <div className="flex items-start gap-3">
                          <span
                            aria-hidden="true"
                            className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${
                              read
                                ? 'border border-border-strong bg-transparent'
                                : 'bg-primary-strong ring-4 ring-primary/20'
                            }`}
                          />
                          <div className="min-w-0 flex-1 text-start">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="text-lg font-extrabold text-ink">{title}</h2>
                                {isAdmin ? (
                                  <span
                                    data-testid={`notification-category-${adminCategoryOf(item.type)}`}
                                    className="inline-flex items-center rounded-full border border-admin-border bg-admin-selected px-2.5 py-0.5 text-xs font-bold text-admin"
                                  >
                                    {adminCategoryOf(item.type) === 'recharges'
                                      ? lang === 'ar'
                                        ? 'طلب شحن'
                                        : 'Recharge request'
                                      : adminCategoryOf(item.type) === 'essays'
                                        ? lang === 'ar'
                                          ? 'تقييم واجب'
                                          : 'Assignment review'
                                        : lang === 'ar'
                                          ? 'تنبيه عام'
                                          : 'General'}
                                  </span>
                                ) : null}
                              </div>
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                                  read
                                    ? 'border-border bg-field text-muted'
                                    : 'border-primary-strong/40 bg-primary/15 text-primary-strong'
                                }`}
                              >
                                {read ? <IconCheck size={12} /> : <IconBell size={12} />}
                                <span>
                                  {read
                                    ? t.notificationsRead
                                    : lang === 'ar'
                                      ? 'غير مقروء'
                                      : t.notificationsUnread}
                                </span>
                              </span>
                            </div>
                            <p className="mt-2 leading-relaxed text-muted">{body}</p>
                            <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-ink/80">
                              <IconClock size={14} className="shrink-0" />
                              <span>
                                {item.type === 'SUBSCRIPTION_EXPIRED'
                                  ? t.notificationsExpiredOn
                                  : t.notificationsDate}
                              </span>{' '}
                              <span dir={lang === 'ar' ? 'rtl' : 'ltr'} className="inline-block tabular-nums">
                                <time dateTime={item.occurredAt}>
                                  {date.format(new Date(item.occurredAt))}
                                </time>
                              </span>
                            </p>
                            <div className="mt-4 flex flex-wrap items-center gap-2 sm:gap-3">
                              {href ? (
                                <a
                                  href={href}
                                  onClick={() => { if (!read) void store.setRead(item.id, true); }}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control border border-primary-strong/35 bg-surface/80 px-3 text-xs font-bold text-primary-strong no-underline transition-colors hover:bg-interactive sm:gap-2 sm:px-3.5 sm:text-sm"
                                >
                                  <span>
                                    {item.target?.kind === 'WALLET'
                                      ? t.notificationsOpenWallet
                                      : item.target?.kind === 'ADMIN_RECHARGE'
                                        ? item.target.requestId
                                          ? lang === 'ar'
                                            ? 'فتح طلب الشحن'
                                            : 'Open recharge request'
                                          : lang === 'ar'
                                            ? 'مراجعة طلبات الشحن'
                                            : 'Review recharges'
                                        : item.target?.kind === 'ADMIN_ASSESSMENTS'
                                          ? lang === 'ar'
                                            ? 'مراجعة الحلول'
                                            : 'Review submissions'
                                          : item.target?.kind === 'STUDENT_ASSESSMENT'
                                            ? item.type === 'ASSESSMENT_APPROVED'
                                              ? lang === 'ar'
                                                ? 'عرض نتيجة التقييم'
                                                : 'View assessment result'
                                              : lang === 'ar'
                                                ? 'مراجعة الملاحظة وإعادة الحل'
                                                : 'Review feedback & resubmit'
                                            : item.target?.kind === 'COURSE_LEARN'
                                              ? lang === 'ar'
                                                ? 'العودة إلى الدورة'
                                                : 'Open course'
                                              : t.notificationsOpenCourse}
                                  </span>
                                  <IconArrowEnd size={16} />
                                </a>
                              ) : item.type === 'ADMIN_ANNOUNCEMENT' ? (
                                <a
                                  href={isAdmin ? '#/admin/summary' : '#/dashboard'}
                                  onClick={() => { if (!read) void store.setRead(item.id, true); }}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control border border-border-strong bg-surface/80 px-3 text-xs font-bold text-ink no-underline transition-colors hover:border-primary-strong hover:text-primary-strong sm:gap-2 sm:px-3.5 sm:text-sm"
                                >
                                  <span>
                                    {isAdmin
                                      ? lang === 'ar'
                                        ? 'فتح لوحة الإدارة'
                                        : 'Open Admin overview'
                                      : lang === 'ar'
                                        ? 'فتح دوراتي'
                                        : 'Open My learning'}
                                  </span>
                                  <IconArrowEnd size={16} />
                                </a>
                              ) : (
                                <span className="flex min-h-[44px] items-center gap-2 text-sm text-muted">
                                  <IconInfo size={16} />
                                  <span>{t.notificationsUnavailable}</span>
                                </span>
                              )}
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={busy}
                                aria-label={`${read ? t.notificationsMarkUnread : t.notificationsMarkRead} — ${title}`}
                                onClick={(event) => {
                                  const button = event.currentTarget;
                                  void store.setRead(item.id, !read).then(() => {
                                    if (!document.contains(button))
                                      document
                                        .querySelector<HTMLButtonElement>(
                                          'button[aria-pressed="true"][data-notification-filter]',
                                        )
                                        ?.focus();
                                  });
                                }}
                              >
                                {read ? null : <IconCheck size={15} />}
                                <span>
                                  {state.busy === item.id
                                    ? t.notificationsSaving
                                    : read
                                      ? t.notificationsMarkUnread
                                      : t.notificationsMarkRead}
                                </span>
                              </Button>
                            </div>
                          </div>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </PaginatedCollection>
              {state.nextCursor !== null ? (
                <FormActions className="mt-6">
                  <Button
                    variant="secondary"
                    disabled={state.loading || state.loadingMore || busy}
                    onClick={() => void store.loadMore()}
                  >
                    {state.loadingMore
                      ? lang === 'ar'
                        ? 'جاري التحميل…'
                        : t.notificationsLoading
                      : t.notificationsMore}
                  </Button>
                </FormActions>
              ) : null}
            </>
          )}
        </div>
      </Container>
    </main>
  );
}
