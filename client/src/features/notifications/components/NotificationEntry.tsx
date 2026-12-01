import { IconAlert, IconBell } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import { useNotifications } from '../context';

export function unreadCountLabel(
  count: number,
  fallbackUnit: string,
  lang: 'ar' | 'en',
  formatted: string,
): string {
  if (lang !== 'ar') return `${formatted} ${fallbackUnit}`;
  if (count === 0) return 'مفيش إشعارات غير مقروءة';
  if (count === 1) return 'إشعار واحد غير مقروء';
  if (count === 2) return 'إشعارين غير مقروءين';
  const mod100 = count % 100;
  if (mod100 >= 3 && mod100 <= 10) return `${formatted} إشعارات غير مقروءة`;
  return `${formatted} إشعار غير مقروء`;
}

export function BellIcon({ className = 'h-5 w-5' }: { className?: string }): JSX.Element {
  return <IconBell className={className} />;
}

export function NotificationEntry({
  current,
  compact = false,
}: {
  current: boolean;
  compact?: boolean;
}): JSX.Element {
  const { t, lang } = useLang();
  const { state } = useNotifications();
  const count = state.unreadCount;
  const number = new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB');
  const description = state.countError
    ? t.notificationsCountError
    : count === null
      ? t.notificationsLoadingCount
      : unreadCountLabel(count, t.notificationsUnreadCount, lang, number.format(count));
  return (
    <a
      href="#/notifications"
      aria-current={current ? 'page' : undefined}
      aria-label={`${t.navNotifications} — ${description}`}
      data-testid="notification-entry"
      className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-control px-3 py-2 text-sm font-bold text-muted no-underline transition-colors hover:bg-interactive hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-primary-strong"
    >
      <IconBell className="h-5 w-5" />
      <span className={compact ? 'sr-only' : undefined}>{t.navNotifications}</span>
      {state.countError ? (
        <span aria-hidden="true" className="inline-flex items-center text-error-fg">
          <IconAlert size={14} />
        </span>
      ) : count !== null && count > 0 ? (
        <bdi
          aria-hidden="true"
          className="rounded-full bg-primary px-2 py-0.5 text-xs font-extrabold tabular-nums text-primary-ink"
        >
          {count > 99 ? `${number.format(99)}+` : number.format(count)}
        </bdi>
      ) : null}
    </a>
  );
}
