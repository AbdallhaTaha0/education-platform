import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { IconArrowStart, IconBell } from '../../../components/ui/Icons';
import type { Lang, Strings } from '../../../i18n';
import type { NotificationCategory } from '../notificationFilters';

interface NotificationsEmptyStateProps {
  lang: Lang;
  t: Strings;
  isAdmin: boolean;
  category: NotificationCategory;
  unreadOnly: boolean;
  busy: boolean;
  onShowAll: () => void;
}

export function NotificationsEmptyState({
  lang,
  t,
  isAdmin,
  category,
  unreadOnly,
  busy,
  onShowAll,
}: NotificationsEmptyStateProps): JSX.Element {
  const filtered = category !== 'all' || unreadOnly;

  return (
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
          : unreadOnly
            ? t.notificationsEmptyUnread
            : t.notificationsEmpty}
      </h2>
      <p className="mt-2 text-muted">
        {category !== 'all'
          ? lang === 'ar'
            ? 'يمكنك العودة لعرض جميع الإشعارات من عامل التصفية أعلاه.'
            : 'You can switch back to All notifications using the filter above.'
          : unreadOnly && lang === 'ar'
            ? 'تمت قراءة جميع إشعاراتك. يمكنك عرض الكل من عامل التصفية أعلاه.'
            : t.notificationsEmptyBody}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2.5">
        {filtered ? (
          <Button
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={onShowAll}
          >
            {lang === 'ar' ? 'عرض جميع الإشعارات' : 'Show all notifications'}
          </Button>
        ) : null}
        <a
          className={
            !filtered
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
  );
}
