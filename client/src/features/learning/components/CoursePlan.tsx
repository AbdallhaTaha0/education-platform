import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../../auth';
import { useTranslate, useLang } from '../../../i18n';
import { CourseOutline, type LearningLabels } from './Learning';
import { filterOutlineByTitle } from '../search/normalize';
import { formatDurationTotal, sumDurations } from '../materials/duration';
import type { OutlineSection } from '../types/models';
import { ProgressBar } from '../../../components/ui/ProgressBar';
import { IconClock, IconClose, IconSearch } from '../../../components/ui/Icons';

export function useLearningLabels(): LearningLabels {
  const t = useTranslate();
  return {
    active: t('learningActive'), expired: t('learningExpired'),
    continueLearning: t('learningContinue'), renew: t('learningRenew'),
    expiresOn: t('learningExpiresOn'), progress: t('learningProgress'),
    completed: t('learningCompleted'), notStarted: t('learningNotStarted'),
    resume: t('learningResume'), lessonCount: t('learningLessonCount'),
    emptyActive: t('learningEmptyActive'), emptyExpired: t('learningEmptyExpired'),
    noSubscription: t('learningNoSubscription'), browseCourses: t('learningBrowse'),
  };
}

export function CoursePlan({ sections, selectedLessonId, onSelect, disabled = false, courseSlug }: {
  sections: OutlineSection[];
  selectedLessonId: string | null;
  onSelect: (id: string) => void;
  disabled?: boolean;
  courseSlug?: string;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const labels = useLearningLabels();
  const lessons = sections.flatMap(section => section.lessons);
  const completed = lessons.filter(lesson => lesson.completed).length;
  const percent = lessons.length ? Math.round(completed / lessons.length * 100) : 0;
  const courseTotal = useMemo(
    () => sumDurations(lessons.map((lesson) => lesson.durationSeconds)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sections],
  );

  // Lesson/section-title search over the already-authorized outline only.
  // Filtering never triggers playback, progress writes or access changes:
  // it only narrows the rendered rows and expands matching sections.
  const [query, setQuery] = useState('');
  const [bookmarksOnly, setBookmarksOnly] = useState(false);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem('fayq_lesson_bookmarks_v1');
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    let active = true;
    void apiFetch<{ data: { bookmarks: Array<{ lessonId: string }> } }>('/learning/bookmarks', {
      retryOnAuth: true,
    })
      .then((res) => {
        if (!active || !Array.isArray(res.data?.bookmarks)) return;
        const synced = new Set(res.data.bookmarks.map((b) => b.lessonId));
        setBookmarkedIds(synced);
        try {
          window.localStorage.setItem('fayq_lesson_bookmarks_v1', JSON.stringify([...synced]));
        } catch {
          /* ignore */
        }
      })
      .catch(() => {
        /* keep local cache on transient error */
      });
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<{ lessonId?: string; bookmarked?: boolean }>).detail;
      if (!detail?.lessonId || typeof detail.bookmarked !== 'boolean') return;
      setBookmarkedIds((prev) => {
        const next = new Set(prev);
        if (detail.bookmarked) next.add(detail.lessonId as string);
        else next.delete(detail.lessonId as string);
        return next;
      });
    };
    window.addEventListener('fayq-lesson-bookmark', onSync);
    return () => {
      active = false;
      window.removeEventListener('fayq-lesson-bookmark', onSync);
    };
  }, []);
  const toggleBookmark = (lessonId: string) => {
    const added = !bookmarkedIds.has(lessonId);
    const next = new Set(bookmarkedIds);
    if (added) next.add(lessonId);
    else next.delete(lessonId);
    setBookmarkedIds(next);
    const syncLocal = (set: Set<string>, bookmarked: boolean) => {
      try {
        window.localStorage.setItem('fayq_lesson_bookmarks_v1', JSON.stringify([...set]));
        window.dispatchEvent(new CustomEvent('fayq-lesson-bookmark', { detail: { lessonId, bookmarked } }));
      } catch {
        /* ignore */
      }
    };
    syncLocal(next, added);
    if (courseSlug) {
      void apiFetch(
        `/learning/courses/${encodeURIComponent(courseSlug)}/lessons/${encodeURIComponent(lessonId)}/bookmark`,
        { method: 'PUT', body: { bookmarked: added } },
      ).catch(() => {
        const rollback = new Set(next);
        if (added) rollback.delete(lessonId);
        else rollback.add(lessonId);
        setBookmarkedIds(rollback);
        syncLocal(rollback, !added);
      });
    }
  };
  const courseBookmarkCount = lessons.filter((l) => bookmarkedIds.has(l.lessonId)).length;
  const [userExpanded, setUserExpanded] = useState<Record<string, boolean> | null>(null);
  const savedExpanded = useRef<Record<string, boolean> | null>(null);
  const filtering = query.trim().length > 0;

  const filtered = useMemo(
    () => filterOutlineByTitle(sections, query),
    [sections, query],
  );

  const visibleSections = useMemo(() => {
    const base = filtering ? filtered.sections : sections;
    if (!bookmarksOnly) return base;
    return base
      .map((s) => ({ ...s, lessons: s.lessons.filter((l) => bookmarkedIds.has(l.lessonId)) }))
      .filter((s) => s.lessons.length > 0);
  }, [filtering, filtered.sections, sections, bookmarksOnly, bookmarkedIds]);

  const expanded: Record<string, boolean> | undefined = filtering
    ? Object.fromEntries(filtered.matchingSectionIds.map((id) => [id, true]))
    : (userExpanded ?? undefined);

  function handleQueryChange(value: string): void {
    if (!filtering && value.trim().length > 0) {
      // Remember the browsing expand state so clearing restores it.
      savedExpanded.current = userExpanded;
    }
    if (value.trim().length === 0 && savedExpanded.current !== undefined) {
      setUserExpanded(savedExpanded.current);
      savedExpanded.current = null;
    }
    setQuery(value);
  }

  function clearSearch(): void {
    setQuery('');
    if (savedExpanded.current !== undefined) {
      setUserExpanded(savedExpanded.current);
      savedExpanded.current = null;
    }
  }

  return (
    <nav aria-label={ar ? 'محتوى الدورة' : 'Course plan'} className="course-plan" data-testid="course-plan">
      <div className="rounded-card border border-border bg-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-ink">{ar ? 'محتوى الدورة' : 'Course plan'}</h2>
          {lessons.length > 0 ? (
            <span className="rounded-full border border-border bg-elevated px-3 py-1 text-sm font-bold tabular-nums text-ink" dir="ltr">{percent}%</span>
          ) : null}
        </div>
        <p className="mt-2 text-sm tabular-nums text-ink/85">
          {ar
            ? lessons.length === 0
              ? '0 دروس · 0 أقسام'
              : `أكملت ${completed} من ${lessons.length} دروس · ${sections.length} ${sections.length >= 2 && sections.length <= 10 ? 'أقسام' : 'قسم'}`
            : lessons.length === 0
              ? '0 lessons · 0 sections'
              : `${completed} of ${lessons.length} lessons completed · ${sections.length} ${sections.length === 1 ? 'section' : 'sections'}`}
        </p>
        {lessons.length > 0 ? (
          <>
            <p data-testid="course-duration" dir="ltr" className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium tabular-nums text-ink/75">
              <IconClock className="h-4 w-4 shrink-0" />
              <span>{formatDurationTotal(courseTotal, lang)}</span>
            </p>
            <ProgressBar value={percent} label={labels.progress} className="mt-3" />
            <p className="mt-2 text-xs leading-relaxed text-ink/75">{ar ? 'تُحفظ نقطة التوقّف تلقائيًا لمتابعة المشاهدة لاحقًا.' : 'Your playback position is saved automatically for resuming.'}</p>
            <div className="mt-4">
              <label htmlFor="course-plan-search" className="mb-2 block text-sm font-semibold text-ink">
                {ar ? 'ابحث في دروس الدورة' : 'Search course lessons'}
              </label>
              <div className="flex items-center gap-2">
                <div className="flex min-h-[44px] w-full items-center rounded-control border border-border-strong bg-field transition-colors focus-within:border-primary-strong focus-within:ring-2 focus-within:ring-primary/25">
                  <span className="pointer-events-none flex shrink-0 items-center ps-3 text-muted">
                    <IconSearch className="h-4 w-4" />
                  </span>
                  <input
                    id="course-plan-search"
                    data-testid="course-plan-search"
                    type="search"
                    autoComplete="off"
                    value={query}
                    onChange={(e) => handleQueryChange(e.target.value)}
                    placeholder={ar ? 'ابحث باسم الدرس أو القسم…' : 'Search lesson or section titles…'}
                    className="min-h-[44px] min-w-0 flex-1 border-0 bg-transparent px-3 py-2 text-start text-sm text-ink placeholder:text-muted focus:outline-2 focus:outline-transparent"
                  />
                </div>
                {filtering ? (
                  <button
                    type="button"
                    data-testid="course-plan-search-clear"
                    onClick={clearSearch}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-control border border-border-strong bg-elevated px-3 text-sm font-semibold text-ink transition-colors hover:border-primary-strong hover:bg-interactive"
                  >
                    <IconClose className="h-4 w-4" />
                    <span>{ar ? 'مسح البحث' : 'Clear search'}</span>
                  </button>
                ) : null}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <p data-testid="course-plan-search-count" role="status" aria-live="polite" className="text-sm tabular-nums text-muted">
                  {filtering
                    ? ar
                      ? `${filtered.matchCount} نتيجة بحث`
                      : `${filtered.matchCount} search results`
                    : ar
                      ? `${lessons.length} دروس`
                      : `${lessons.length} lessons`}
                </p>
                <button
                  type="button"
                  data-testid="course-plan-bookmarks-filter"
                  aria-pressed={bookmarksOnly}
                  onClick={() => setBookmarksOnly((v) => !v)}
                  className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
                    bookmarksOnly
                      ? 'border-primary-strong bg-selected text-primary-strong'
                      : 'border-border bg-field text-muted hover:border-border-strong hover:text-ink'
                  }`}
                >
                  <span>{ar ? 'المحفوظة للمراجعة' : 'Bookmarked'}</span>
                  {courseBookmarkCount > 0 ? (
                    <span className="rounded-full bg-primary/20 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-strong">
                      {courseBookmarkCount}
                    </span>
                  ) : null}
                </button>
              </div>
            </div>
            <p className="mt-3 text-sm text-ink/75">{ar ? 'اختر الدرس الذي تريد مشاهدته. عند وجود اختبار مطلوب، أتمّه لفتح الدروس التالية.' : 'Choose a lesson to watch. Pass required assessments to unlock the following lessons.'}</p>
          </>
        ) : null}
      </div>
      {lessons.length > 0 ? (
      <div className="course-plan__sections mt-3">
        {(filtering || bookmarksOnly) && visibleSections.length === 0 ? (
          <p data-testid="course-plan-search-empty" role="status" className="rounded-card border border-border bg-surface p-4 text-sm text-muted">
            {bookmarksOnly
              ? ar
                ? 'لم تحفظ أي دروس للمراجعة بعد. اضغط على علامة الحفظ بجانب أي درس.'
                : 'No bookmarked lessons yet. Tap the bookmark icon next to any lesson.'
              : ar
                ? 'لا توجد دروس مطابقة لبحثك.'
                : 'No lessons match your search.'}
          </p>
        ) : (
          <CourseOutline
            sections={visibleSections}
            selectedLessonId={selectedLessonId}
            onSelect={onSelect}
            labels={labels}
            lang={lang}
            disabled={disabled}
            expanded={bookmarksOnly ? Object.fromEntries(visibleSections.map((s) => [s.sectionId, true])) : expanded}
            bookmarkedIds={bookmarkedIds}
            onToggleBookmark={toggleBookmark}
            onToggleSection={(sectionId, open) => {
              if (filtering || bookmarksOnly) return;
              setUserExpanded((prev) => ({ ...(prev ?? {}), [sectionId]: open }));
            }}
          />
        )}
      </div>
      ) : null}
    </nav>
  );
}
