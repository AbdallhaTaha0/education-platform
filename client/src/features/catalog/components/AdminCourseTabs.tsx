import { useEffect, useState } from 'react';
import { useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { fetchAdminCourses } from '../api/client';
import type { AdminCourseSummary } from '../types/models';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { Field, adornedInputClassName } from '../../../components/ui/Field';
import { IconChevronDown, IconCourses, IconSearch } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';

/** Each course has a bookmarkable workspace; these are route links, not local panels. */
export function AdminCourseTabs({
  current,
  currentTitle,
  courses: supplied,
}: {
  current?: string;
  currentTitle?: { ar: string; en: string };
  courses?: AdminCourseSummary[];
}): JSX.Element {
  const { user } = useAuth();
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [loaded, setLoaded] = useState<AdminCourseSummary[]>([]);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded || supplied || user?.role !== 'ADMIN' || loaded.length > 0) return;
    let active = true;
    setFailed(false);
    void fetchAdminCourses()
      .then((rows) => {
        if (active) setLoaded(rows);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [expanded, supplied, user?.role, loaded.length]);

  const courses = (supplied ?? loaded).map((c) =>
    c.id === current && currentTitle ? { ...c, titleAr: currentTitle.ar, titleEn: currentTitle.en } : c,
  );
  const filtered = courses.filter((c) =>
    `${c.titleAr} ${c.titleEn} ${c.slug}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <nav
      aria-label={ar ? 'التنقل بين الكورسات' : 'Course workspaces'}
      data-testid="admin-course-switcher"
      className={`${
        current ? 'my-2 border-admin-border bg-admin-surface p-3.5' : 'my-5 border-border bg-surface p-4'
      } rounded-card border`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {current ? (
          <h2 className="sr-only">{ar ? 'اختار الكورس' : 'Choose a course'}</h2>
        ) : (
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <IconCourses size={18} className="text-admin" />
            <span>{ar ? 'اختار الكورس' : 'Choose a course'}</span>
          </h2>
        )}
        <a
          href="#/admin/catalog"
          aria-current={!current ? 'page' : undefined}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-control border px-3.5 py-2 text-sm font-bold no-underline transition-colors ${
            !current
              ? 'border-admin/60 bg-admin-selected text-admin'
              : 'border-border bg-field text-ink hover:border-admin-border hover:bg-admin-selected hover:text-admin'
          }`}
        >
          <IconCourses size={15} />
          <span>
            {current
              ? ar
                ? 'كل الكورسات'
                : 'All courses'
              : ar
                ? 'كل الكورسات وإضافة كورس'
                : 'All courses & create course'}
          </span>
        </a>
        {current ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="course-switcher-options"
            onClick={() => setExpanded(!expanded)}
            className="inline-flex min-h-[44px] min-w-0 basis-full flex-1 items-center justify-between gap-2 break-words rounded-control border border-admin-border bg-field px-3.5 py-2 text-start text-sm font-bold text-ink transition-colors hover:border-admin sm:basis-auto"
          >
            <span className="truncate">
              {ar ? 'تغيير الكورس' : 'Change course'}
              {currentTitle ? ` · ${ar ? currentTitle.ar : currentTitle.en}` : ''}
            </span>
            <IconChevronDown
              size={16}
              className={`transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
            />
          </button>
        ) : null}
      </div>

      <div id="course-switcher-options" hidden={Boolean(current && !expanded)}>
        <div className="mt-3">
          <Field
            id="course-switcher-search"
            label={ar ? 'ابحث عن كورس للانتقال ليه' : 'Find a course workspace'}
            startAdornment={<IconSearch size={16} />}
            className="!mb-0"
          >
            <input
              id="course-switcher-search"
              value={query}
              maxLength={100}
              onChange={(e) => setQuery(e.target.value)}
              className={adornedInputClassName()}
            />
          </Field>
        </div>
        {failed ? (
          <div className="mt-3">
            <Notice kind="error">
              {ar
                ? 'ما قدرناش نحمّل اختصارات الكورسات دلوقتي. استخدم قائمة الكورسات الرئيسية.'
                : 'Course shortcuts could not load. Use the course list.'}
            </Notice>
          </div>
        ) : null}
        <PaginatedCollection id="course-shortcuts" resetKey={query} className="mt-3 flex flex-wrap gap-2">
          {filtered.map((c) => (
            <a
              key={c.id}
              href={`#/admin/courses/${c.workingCopyId ?? c.id}`}
              aria-current={c.id === current ? 'page' : undefined}
              className={`inline-flex min-h-[44px] max-w-full items-center break-words rounded-control border px-4 py-2.5 text-sm font-bold no-underline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
                c.id === current
                  ? 'border-admin bg-admin text-admin-ink'
                  : 'border-border bg-elevated text-ink hover:border-admin-border hover:bg-admin-selected hover:text-admin'
              }`}
            >
              {ar ? c.titleAr : c.titleEn}
            </a>
          ))}
        </PaginatedCollection>
        {query && !filtered.length ? (
          <p className="mt-3 text-sm text-muted">{ar ? 'مفيش كورسات مطابقة.' : 'No matching courses.'}</p>
        ) : null}
      </div>
    </nav>
  );
}
