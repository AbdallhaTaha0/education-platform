import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { StatusBadge } from '../../../components/ui/Badge';
import {
  IconArrowEnd,
  IconBell,
  IconCheck,
  IconClock,
  IconInfo,
} from '../../../components/ui/Icons';
import type { Lang, Strings } from '../../../i18n';
import { notificationHref } from '../inbox';
import type { NotificationItem } from '../types';
import {
  adminCategoryOf,
  getAdminCategoryLabel,
  getNotificationCtaLabel,
} from '../notificationFilters';

interface NotificationListItemProps {
  item: NotificationItem;
  lang: Lang;
  t: Strings;
  isAdmin: boolean;
  busy: boolean;
  busyItemId: string | null;
  dateFormatter: Intl.DateTimeFormat;
  onSetRead: (id: string, read: boolean) => Promise<void>;
}

export function NotificationListItem({
  item,
  lang,
  t,
  isAdmin,
  busy,
  busyItemId,
  dateFormatter,
  onSetRead,
}: NotificationListItemProps): JSX.Element {
  const href = notificationHref(item);
  const title = lang === 'ar' ? item.titleAr : item.titleEn;
  const body = lang === 'ar' ? item.bodyAr : item.bodyEn;
  const read = item.readAt !== null;
  const adminCategory = adminCategoryOf(item.type);

  return (
    <li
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
                  <StatusBadge
                    tone="admin"
                    testId={`notification-category-${adminCategory}`}
                  >
                    {getAdminCategoryLabel(adminCategory, lang)}
                  </StatusBadge>
                ) : null}
              </div>
              <StatusBadge
                tone={read ? 'neutral' : 'info'}
                icon={read ? <IconCheck size={12} /> : <IconBell size={12} />}
                className={
                  read
                    ? ''
                    : '!border-primary-strong/40 !bg-primary/15 !text-primary-strong'
                }
              >
                {read
                  ? t.notificationsRead
                  : lang === 'ar'
                    ? 'غير مقروء'
                    : t.notificationsUnread}
              </StatusBadge>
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
                  {dateFormatter.format(new Date(item.occurredAt))}
                </time>
              </span>
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 sm:gap-3">
              {href ? (
                <a
                  href={href}
                  onClick={() => { if (!read) void onSetRead(item.id, true); }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control border border-primary-strong/35 bg-surface/80 px-3 text-xs font-bold text-primary-strong no-underline transition-colors hover:bg-interactive sm:gap-2 sm:px-3.5 sm:text-sm"
                >
                  <span>{getNotificationCtaLabel(item, lang, t)}</span>
                  <IconArrowEnd size={16} />
                </a>
              ) : item.type === 'ADMIN_ANNOUNCEMENT' ? (
                <a
                  href={isAdmin ? '#/admin/summary' : '#/dashboard'}
                  onClick={() => { if (!read) void onSetRead(item.id, true); }}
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
                  void onSetRead(item.id, !read).then(() => {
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
                  {busyItemId === item.id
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
}
