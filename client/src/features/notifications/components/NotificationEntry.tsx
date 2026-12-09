import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../../auth';
import { IconAlert, IconArrowEnd, IconBell } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import { useNotifications } from '../context';
import { notificationHref } from '../inbox';
import type { InboxPage, NotificationItem } from '../types';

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

function relativeTimeLabel(iso: string, lang: 'ar' | 'en'): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return lang === 'ar' ? 'الآن' : 'Now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return lang === 'ar' ? `منذ ${mins} د` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return lang === 'ar' ? `منذ ${hours} س` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return lang === 'ar' ? `منذ ${days} ي` : `${days}d`;
}

function itemActionLabel(item: NotificationItem, lang: 'ar' | 'en'): string {
  if (item.target?.kind === 'WALLET') return lang === 'ar' ? 'عرض المحفظة' : 'View wallet';
  if (item.target?.kind === 'ADMIN_RECHARGE') {
    return item.target.requestId
      ? lang === 'ar'
        ? 'فتح طلب الشحن'
        : 'Open recharge request'
      : lang === 'ar'
        ? 'مراجعة طلبات الشحن'
        : 'Review recharges';
  }
  if (item.target?.kind === 'ADMIN_ASSESSMENTS') {
    return lang === 'ar' ? 'افتح الحل للمراجعة' : 'Review submission';
  }
  if (item.target?.kind === 'STUDENT_ASSESSMENT') {
    return lang === 'ar' ? 'راجع الملاحظة وأعد الحل' : 'Review feedback & retry';
  }
  if (item.target?.kind === 'COURSE_LEARN') return lang === 'ar' ? 'العودة للكورس' : 'Open course';
  return lang === 'ar' ? 'عرض التفاصيل' : 'View details';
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
  const ar = lang === 'ar';
  const { store, state } = useNotifications();
  const count = state.unreadCount;
  const hasUnread = count !== null && count > 0;
  const number = new Intl.NumberFormat(ar ? 'ar-EG' : 'en-GB');
  const description = state.countError
    ? t.notificationsCountError
    : count === null
      ? t.notificationsLoadingCount
      : unreadCountLabel(count, t.notificationsUnreadCount, lang, number.format(count));

  const [open, setOpen] = useState(false);
  const [previewItems, setPreviewItems] = useState<NotificationItem[] | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const loadedRevisionRef = useRef<string | null>(null);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canHoverPreview =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover)').matches;

  const storeUnread = useMemo(
    () =>
      state.loaded ? state.items.filter((item) => item.readAt === null).slice(0, 3) : null,
    [state.loaded, state.items],
  );
  const visiblePreview =
    storeUnread && storeUnread.length > 0 ? storeUnread : (previewItems ?? []);

  useEffect(() => {
    if (!hasUnread) setOpen(false);
  }, [hasUnread]);

  useEffect(() => {
    return () => {
      if (openTimerRef.current) clearTimeout(openTimerRef.current);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open || !hasUnread) return;
    if (storeUnread && storeUnread.length > 0) return;
    if (loadedRevisionRef.current === state.revision) return;
    let active = true;
    loadedRevisionRef.current = state.revision;
    setPreviewLoading(true);
    void apiFetch<{ data: InboxPage }>('/notifications?limit=3&unreadOnly=true')
      .then((res) => {
        if (!active) return;
        setPreviewItems(res.data.items.slice(0, 3));
      })
      .catch(() => {
        /* best-effort hover preview */
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, hasUnread, state.revision, storeUnread]);

  function scheduleOpen(): void {
    if (!hasUnread || current || !canHoverPreview) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (open) return;
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      setOpen(true);
    }, 160);
  }

  function scheduleClose(): void {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, 180);
  }

  return (
    <div
      className="relative inline-flex shrink-0"
      onMouseEnter={scheduleOpen}
      onMouseLeave={scheduleClose}
      onFocus={() => {
        if (hasUnread && !current && canHoverPreview) {
          if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
          setOpen(true);
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) setOpen(false);
      }}
    >
      <a
        href="#/notifications"
        aria-current={current ? 'page' : undefined}
        aria-label={`${t.navNotifications} — ${description}`}
        aria-haspopup={hasUnread && !current ? 'true' : undefined}
        aria-expanded={open ? 'true' : undefined}
        data-testid="notification-entry"
        onClick={() => setOpen(false)}
        className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-control px-3 py-2 text-sm font-bold text-muted no-underline transition-colors hover:bg-interactive hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-primary-strong"
      >
        <IconBell className="h-5 w-5" />
        <span className={compact ? 'sr-only' : undefined}>{t.navNotifications}</span>
        {state.countError ? (
          <span aria-hidden="true" className="inline-flex items-center text-error-fg">
            <IconAlert size={14} />
          </span>
        ) : hasUnread ? (
          <bdi
            aria-hidden="true"
            className="rounded-full bg-primary px-2 py-0.5 text-xs font-extrabold tabular-nums text-primary-ink"
          >
            {count > 99 ? `${number.format(99)}+` : number.format(count)}
          </bdi>
        ) : null}
      </a>

      {open && hasUnread && !current ? (
        <div
          role="region"
          aria-label={ar ? 'معاينة الإشعارات الجديدة' : 'Unread notifications preview'}
          data-testid="notification-hover-preview"
          className="absolute end-0 top-full z-50 mt-2 w-[320px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border-strong bg-surface text-start shadow-lift"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-xs font-extrabold text-ink">
                {ar ? 'إشعارات جديدة' : 'Unread notifications'}
              </span>
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold tabular-nums text-primary-strong">
                {number.format(count)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setPreviewItems([]);
                void store.readAll();
              }}
              className="text-xs font-semibold text-muted transition-colors hover:text-ink"
            >
              {t.notificationsMarkAll}
            </button>
          </div>

          {previewLoading && visiblePreview.length === 0 ? (
            <p className="px-3.5 py-4 text-xs text-muted">{t.loading}</p>
          ) : visiblePreview.length > 0 ? (
            <ul className="divide-y divide-border">
              {visiblePreview.map((item) => {
                const href = notificationHref(item) ?? '#/notifications';
                const title = ar ? item.titleAr : item.titleEn;
                const body = ar ? item.bodyAr : item.bodyEn;
                return (
                  <li key={item.id}>
                    <a
                      href={href}
                      onClick={() => {
                        setOpen(false);
                        if (item.readAt === null) void store.setRead(item.id, true);
                      }}
                      className="block px-3.5 py-2.5 no-underline transition-colors hover:bg-interactive"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 shrink-0 rounded-full bg-primary-strong"
                          />
                          <span className="truncate text-xs font-extrabold text-ink">{title}</span>
                        </div>
                        <span className="shrink-0 text-xs tabular-nums text-muted">
                          {relativeTimeLabel(item.occurredAt, lang)}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-muted">{body}</p>
                      <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-primary-strong">
                        <span>{itemActionLabel(item, lang)}</span>
                        <IconArrowEnd size={12} />
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : null}

          <a
            href="#/notifications"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between border-t border-border bg-elevated/60 px-3.5 py-2.5 text-xs font-bold text-primary-strong no-underline transition-colors hover:bg-interactive"
          >
            <span>{ar ? 'عرض كل الإشعارات' : 'View all notifications'}</span>
            <IconArrowEnd size={14} />
          </a>
        </div>
      ) : null}
    </div>
  );
}
