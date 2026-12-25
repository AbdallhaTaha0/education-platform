import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { Container, Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { IconArrowEnd, IconBell } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { NotificationsSkeleton } from '../../../components/ui/Skeletons';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { formatNumber } from '../../../utils/format';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { unreadCountLabel } from '../components/NotificationEntry';
import { NotificationsToolbar } from '../components/NotificationsToolbar';
import { NotificationsEmptyState } from '../components/NotificationsEmptyState';
import { NotificationListItem } from '../components/NotificationListItem';
import { useNotifications } from '../context';
import {
  filterNotifications,
  getNotificationCounts,
  type NotificationCategory,
} from '../notificationFilters';

export function NotificationsPage(): JSX.Element {
  const { status, user, lastAuthCode } = useAuth();
  const { t, lang } = useLang();
  const { store, state, connection } = useNotifications();
  const heading = useRef<HTMLHeadingElement>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [category, setCategory] = useState<NotificationCategory>('all');
  const isAdmin = user?.role === 'ADMIN';
  const counts = getNotificationCounts(state.items, isAdmin);
  const visibleItems = filterNotifications(state.items, category, isAdmin);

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

  const dateFormatter = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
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
                {isAdmin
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
              <NotificationsToolbar
                lang={lang}
                t={t}
                isAdmin={isAdmin}
                state={state}
                busy={busy}
                category={category}
                counts={counts}
                onCategoryChange={setCategory}
                onSetUnreadOnly={(unreadOnly) => store.setFilter(unreadOnly)}
                onRefresh={() => void store.refresh()}
                onReadAll={() => void store.readAll()}
              />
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
                      formatNumber(state.unreadCount, lang === 'ar'),
                    )
                  : ''}
              </p>
              {state.loading && !state.loaded ? <NotificationsSkeleton label={t.notificationsLoading} /> : null}
              {state.loaded && visibleItems.length === 0 && !state.error ? (
                <NotificationsEmptyState
                  lang={lang}
                  t={t}
                  isAdmin={isAdmin}
                  category={category}
                  unreadOnly={state.unreadOnly}
                  busy={busy}
                  onShowAll={() => {
                    setCategory('all');
                    if (state.unreadOnly) store.setFilter(false);
                  }}
                />
              ) : null}
              <PaginatedCollection
                as="ul"
                id="notifications"
                resetKey={`${String(state.unreadOnly)}:${category}`}
                disabled={state.loading || state.loadingMore || busy}
                className="space-y-3.5"
              >
                {visibleItems.map((item) => (
                  <NotificationListItem
                    key={item.id}
                    item={item}
                    lang={lang}
                    t={t}
                    isAdmin={isAdmin}
                    busy={busy}
                    busyItemId={state.busy}
                    dateFormatter={dateFormatter}
                    onSetRead={(id, read) => store.setRead(id, read)}
                  />
                ))}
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
