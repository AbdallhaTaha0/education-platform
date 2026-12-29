import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../auth';
import { Card } from '../../../../components/ui/Card';
import { IconArrowEnd, IconBookmark } from '../../../../components/ui/Icons';
import { useLang } from '../../../../i18n';

interface SyncedBookmark {
  lessonId: string;
  lessonTitleAr: string;
  lessonTitleEn: string;
  courseId: string;
  courseSlug: string;
  courseTitleAr: string;
  courseTitleEn: string;
  createdAt: string;
}

export function BookmarkedLessonsCard({
  onContinue,
}: {
  onContinue: (courseSlug: string, lessonId?: string) => void;
}): JSX.Element | null {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [bookmarks, setBookmarks] = useState<SyncedBookmark[]>([]);

  useEffect(() => {
    let active = true;
    void apiFetch<{ data: { bookmarks: SyncedBookmark[] } }>('/learning/bookmarks', {
      retryOnAuth: true,
    })
      .then((res) => {
        if (!active || !Array.isArray(res.data?.bookmarks)) return;
        setBookmarks(res.data.bookmarks.slice(0, 6));
      })
      .catch(() => {
        /* non-blocking revision widget */
      });
    return () => {
      active = false;
    };
  }, []);

  if (bookmarks.length === 0) return null;

  return (
    <Card className="rounded-2xl !p-5 text-start">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <IconBookmark size={16} className="text-primary-strong" />
          <span>{ar ? 'الدروس المحفوظة للمراجعة' : 'Saved for revision'}</span>
        </h2>
        <span className="rounded-full bg-interactive px-2.5 py-0.5 text-xs font-bold tabular-nums text-primary-strong">
          {bookmarks.length}
        </span>
      </div>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {bookmarks.map((item) => (
          <li key={item.lessonId}>
            <button
              type="button"
              onClick={() => onContinue(item.courseSlug, item.lessonId)}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-start transition hover:border-primary-strong/60 hover:bg-interactive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-ink">
                  {ar ? item.lessonTitleAr : item.lessonTitleEn}
                </p>
                <p className="truncate text-xs text-muted">
                  {ar ? item.courseTitleAr : item.courseTitleEn}
                </p>
              </div>
              <IconArrowEnd size={15} className="shrink-0 text-primary-strong" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
