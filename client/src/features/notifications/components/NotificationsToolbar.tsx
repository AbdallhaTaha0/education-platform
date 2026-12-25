import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { IconCheck } from '../../../components/ui/Icons';
import { formatNumber } from '../../../utils/format';
import type { Lang, Strings } from '../../../i18n';
import type { InboxState } from '../inbox';
import type { NotificationCategory, NotificationCounts } from '../notificationFilters';

interface NotificationsToolbarProps {
  lang: Lang;
  t: Strings;
  isAdmin: boolean;
  state: InboxState;
  busy: boolean;
  category: NotificationCategory;
  counts: NotificationCounts;
  onCategoryChange: (next: NotificationCategory | ((prev: NotificationCategory) => NotificationCategory)) => void;
  onSetUnreadOnly: (unreadOnly: boolean) => void;
  onRefresh: () => void;
  onReadAll: () => void;
}

const ACTIVE_PILL_CLASS = 'border-primary-strong bg-selected text-primary-strong';

export function NotificationsToolbar({
  lang,
  t,
  isAdmin,
  state,
  busy,
  category,
  counts,
  onCategoryChange,
  onSetUnreadOnly,
  onRefresh,
  onReadAll,
}: NotificationsToolbarProps): JSX.Element {
  const ar = lang === 'ar';
  const { rechargeCount, essayCount, otherAdminCount } = counts;

  return (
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
                : formatNumber(state.unreadCount, ar)}
            </bdi>
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="secondary"
            disabled={state.loading || busy}
            onClick={onRefresh}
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
              onClick={onReadAll}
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
            onCategoryChange('all');
            onSetUnreadOnly(false);
          }}
          className={!state.unreadOnly && category === 'all' ? ACTIVE_PILL_CLASS : ''}
        >
          {!state.unreadOnly && category === 'all' ? <IconCheck size={15} /> : null}
          <span>{t.notificationsAll}</span>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          data-notification-filter
          aria-pressed={state.unreadOnly}
          disabled={busy}
          onClick={() => {
            onCategoryChange('all');
            onSetUnreadOnly(true);
          }}
          className={state.unreadOnly ? ACTIVE_PILL_CLASS : ''}
        >
          {state.unreadOnly ? <IconCheck size={15} /> : null}
          <span>{ar ? 'غير مقروء' : t.notificationsUnread}</span>
        </Button>
        {isAdmin ? (
          <Button
            variant="secondary"
            size="sm"
            data-testid="notification-filter-recharges"
            aria-pressed={category === 'recharges'}
            disabled={busy}
            onClick={() => {
              onCategoryChange((prev) => (prev === 'recharges' ? 'all' : 'recharges'));
            }}
            className={category === 'recharges' ? ACTIVE_PILL_CLASS : ''}
          >
            {category === 'recharges' ? <IconCheck size={15} /> : null}
            <span>{ar ? 'طلبات الشحن' : 'Recharge requests'}</span>
            {rechargeCount > 0 ? (
              <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-strong">
                {formatNumber(rechargeCount, ar)}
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
            onCategoryChange((prev) => (prev === 'essays' ? 'all' : 'essays'));
          }}
          className={category === 'essays' ? ACTIVE_PILL_CLASS : ''}
        >
          {category === 'essays' ? <IconCheck size={15} /> : null}
          <span>
            {isAdmin
              ? ar
                ? 'واجبات للتصحيح'
                : 'Assignments to assess'
              : ar
                ? 'الواجبات'
                : 'Assignments'}
          </span>
          {essayCount > 0 ? (
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-strong">
              {formatNumber(essayCount, ar)}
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
              onCategoryChange((prev) => (prev === 'other' ? 'all' : 'other'));
            }}
            className={category === 'other' ? ACTIVE_PILL_CLASS : ''}
          >
            {category === 'other' ? <IconCheck size={15} /> : null}
            <span>{ar ? 'تنبيهات أخرى' : 'Other updates'}</span>
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-strong">
              {formatNumber(otherAdminCount, ar)}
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
              onCategoryChange((prev) => (prev === 'wallet' ? 'all' : 'wallet'));
            }}
            className={category === 'wallet' ? ACTIVE_PILL_CLASS : ''}
          >
            {category === 'wallet' ? <IconCheck size={15} /> : null}
            <span>{ar ? 'المحفظة' : 'Wallet'}</span>
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
