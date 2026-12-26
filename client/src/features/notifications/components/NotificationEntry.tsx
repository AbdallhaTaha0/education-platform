import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '../../../auth';
import { IconAlert, IconArrowEnd, IconBell, IconClose } from '../../../components/ui/Icons';
import { useModalKeyboard } from '../../../components/ui/useModalKeyboard';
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
  if (count === 0) return 'لا توجد إشعارات غير مقروءة';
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
  if (item.target?.kind === 'ADMIN_SESSION_ANOMALY') {
    return lang === 'ar' ? 'مراجعة سجل الدخول' : 'Inspect session timeline';
  }
  if (item.target?.kind === 'ADMIN_ASSESSMENTS') {
    return lang === 'ar' ? 'افتح الحل للمراجعة' : 'Review submission';
  }
  if (item.target?.kind === 'STUDENT_ASSESSMENT') {
    if (item.type === 'ASSESSMENT_APPROVED') {
      return lang === 'ar' ? 'عرض نتيجة التقييم' : 'View assessment result';
    }
    return lang === 'ar' ? 'راجع الملاحظة وأعد الحل' : 'Review feedback & retry';
  }
  if (item.target?.kind === 'COURSE_LEARN') return lang === 'ar' ? 'العودة إلى الدورة' : 'Open course';
  return lang === 'ar' ? 'عرض التفاصيل' : 'View details';
}

export function BellIcon({ className = 'h-5 w-5' }: { className?: string }): JSX.Element {
  return <IconBell className={className} />;
}

function useMobileSheet(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 767px)').matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 767px)');
    const onChange = (event: MediaQueryListEvent): void => setIsMobile(event.matches);
    setIsMobile(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return isMobile;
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
  const number = new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB');
  const description = state.countError
    ? t.notificationsCountError
    : count === null
      ? t.notificationsLoadingCount
      : unreadCountLabel(count, t.notificationsUnreadCount, lang, number.format(count));

  const isMobile = useMobileSheet();
  const [open, setOpen] = useState(false);
  const [previewItems, setPreviewItems] = useState<NotificationItem[] | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const loadedRevisionRef = useRef<string | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLAnchorElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const storeUnread = useMemo(
    () =>
      state.loaded ? state.items.filter((item) => item.readAt === null).slice(0, 5) : null,
    [state.loaded, state.items],
  );
  const visiblePreview =
    count === 0 ? [] : storeUnread !== null ? storeUnread : (previewItems ?? []);

  useModalKeyboard(open && !current && isMobile, () => close(true), sheetRef);

  const isEmpty =
    !previewLoading &&
    visiblePreview.length === 0 &&
    (count === 0 || (previewItems !== null && previewItems.length === 0));

  function close(refocus = false): void {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function onKey(event: globalThis.KeyboardEvent): void {
      if (event.key === 'Escape') close(true);
    }
    function onPointerDown(event: globalThis.MouseEvent | globalThis.TouchEvent): void {
      if (isMobile) return;
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
    // close() reads current refs only; re-subscribe when viewport band changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isMobile]);

  useEffect(() => {
    if (open && isMobile) closeButtonRef.current?.focus();
  }, [open, isMobile]);

  useEffect(() => {
    if (count === 0) {
      setPreviewItems([]);
      loadedRevisionRef.current = state.revision;
      return;
    }
    if (!open) return;
    if (storeUnread && storeUnread.length > 0) return;
    if (loadedRevisionRef.current === state.revision) return;
    let active = true;
    loadedRevisionRef.current = state.revision;
    setPreviewLoading(true);
    void apiFetch<{ data: InboxPage }>('/notifications?limit=5&unreadOnly=true')
      .then((res) => {
        if (!active) return;
        setPreviewItems(res.data.items.slice(0, 5));
      })
      .catch(() => {
        if (active) setPreviewItems([]);
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, count, state.revision, storeUnread]);

  function onTriggerClick(event: MouseEvent<HTMLAnchorElement>): void {
    if (current) {
      setOpen(false);
      return;
    }
    event.preventDefault();
    setOpen((value) => !value);
  }

  const panelContent: ReactNode = (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5 max-sm:pe-14">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-sm font-extrabold text-ink sm:text-xs">
            {ar ? 'إشعارات جديدة' : 'Unread notifications'}
          </span>
          {hasUnread ? (
            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold tabular-nums text-primary-strong">
              {number.format(count)}
            </span>
          ) : null}
        </div>
        {hasUnread ? (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setPreviewItems([]);
              void store.readAll();
            }}
            className="min-h-[44px] shrink-0 px-2 text-sm font-semibold text-muted transition-colors hover:text-ink active:scale-[0.97] sm:text-xs"
          >
            {t.notificationsMarkAll}
          </button>
        ) : null}
      </div>

      {previewLoading && visiblePreview.length === 0 ? (
        <div aria-busy="true" className="space-y-3 px-3.5 py-4">
          <span className="sr-only">{t.loading}</span>
          <span aria-hidden="true" className="fayq-skeleton block h-3.5 w-3/4 rounded-full" />
          <span aria-hidden="true" className="fayq-skeleton block h-3 w-1/2 rounded-full" />
          <span aria-hidden="true" className="fayq-skeleton block h-3.5 w-2/3 rounded-full" />
        </div>
      ) : visiblePreview.length > 0 ? (
        <ul className="fayq-fade-in max-h-[50dvh] divide-y divide-border overflow-y-auto">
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
                  className="block px-3.5 py-3 no-underline transition-colors hover:bg-interactive"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full bg-primary-strong"
                      />
                      <span className="truncate text-base font-extrabold text-ink sm:text-sm">{title}</span>
                    </div>
                    <span className="shrink-0 text-sm tabular-nums text-muted sm:text-xs">
                      {relativeTimeLabel(item.occurredAt, lang)}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-base text-muted sm:text-xs">{body}</p>
                  <span className="mt-1.5 inline-flex items-center gap-1 text-sm font-bold text-primary-strong sm:text-xs">
                    <span>{itemActionLabel(item, lang)}</span>
                    <IconArrowEnd size={12} />
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      ) : isEmpty ? (
        <div className="fayq-fade-in px-4 py-6 text-center">
          <p className="text-base font-semibold text-ink sm:text-sm">
            {ar ? 'لا توجد إشعارات جديدة حاليًا' : 'No new notifications right now'}
          </p>
        </div>
      ) : null}

      <a
        href="#/notifications"
        onClick={() => setOpen(false)}
        className="flex min-h-[48px] items-center justify-between border-t border-border bg-elevated/60 px-3.5 py-2.5 text-sm font-bold text-primary-strong no-underline transition-colors hover:bg-interactive sm:text-xs"
      >
        <span>{ar ? 'عرض كل الإشعارات' : 'View all notifications'}</span>
        <IconArrowEnd size={14} />
      </a>
    </>
  );

  const closeLabel = ar ? 'إغلاق الإشعارات' : 'Close notifications';

  return (
    <div ref={wrapRef} className="relative inline-flex shrink-0">
      <a
        ref={triggerRef}
        href="#/notifications"
        aria-current={current ? 'page' : undefined}
        aria-label={`${t.navNotifications} — ${description}`}
        aria-haspopup={current ? undefined : 'true'}
        aria-expanded={current ? undefined : open}
        data-testid="notification-entry"
        onClick={onTriggerClick}
        className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-control px-3 py-2 text-sm font-bold text-muted no-underline transition-[background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-interactive hover:text-ink active:scale-[0.97] aria-[current=page]:bg-selected aria-[current=page]:text-primary-strong"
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

      {open && !current && isMobile && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={ar ? 'معاينة الإشعارات الجديدة' : 'Unread notifications preview'}
              className="fixed inset-0 z-[70]"
            >
              <button
                type="button"
                aria-label={closeLabel}
                onClick={() => close(true)}
                className="fayq-fade-in absolute inset-0 h-full w-full cursor-default bg-scrim"
              />
              <div
                ref={sheetRef}
                tabIndex={-1}
                data-testid="notification-hover-preview"
                className="fayq-sheet-in absolute inset-x-0 bottom-0 max-h-[70dvh] overflow-y-auto rounded-t-2xl border border-border bg-surface pb-[env(safe-area-inset-bottom)] text-start shadow-lift"
              >
                <div aria-hidden="true" className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-border-strong" />
                <button
                  ref={closeButtonRef}
                  type="button"
                  aria-label={closeLabel}
                  onClick={() => close(true)}
                  className="absolute end-2 top-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted transition-[background-color,transform] duration-150 hover:bg-interactive hover:text-ink active:scale-[0.97]"
                >
                  <IconClose size={18} />
                </button>
                {panelContent}
              </div>
            </div>,
            document.body,
          )
        : null}

      {open && !current && !isMobile ? (
        <div
          role="region"
          aria-label={ar ? 'معاينة الإشعارات الجديدة' : 'Unread notifications preview'}
          data-testid="notification-hover-preview"
          style={{ transformOrigin: ar ? 'left top' : 'right top' }}
          className="fayq-pop-in absolute end-0 top-full z-50 mt-2 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border-strong bg-surface text-start shadow-lift"
        >
          {panelContent}
        </div>
      ) : null}
    </div>
  );
}
