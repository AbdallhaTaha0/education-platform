/** Course selection for a combined or single-course parent report.
 *
 * The list is the student's CURRENT eligible canonical memberships from the
 * report-courses contract (including package grants), paged on the server
 * with the returned opaque cursor. Nothing here invents a membership or
 * extends an expired grant.
 */
import { useEffect, useState } from 'react';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { IconArrowEnd, IconArrowStart } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { parentReportsApi, ParentReportsApiError } from '../api';
import { copy, tr } from '../copy';
import type { ReportCourse } from '../types';

const PAGE_LIMIT = 20;

export interface CoursePickerProps {
  studentId: string;
  /** The course this workspace belongs to; preselected for course-only reports. */
  currentCourseId: string;
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

export function ReportCoursePicker({
  studentId,
  currentCourseId,
  selected,
  onChange,
  disabled = false,
}: CoursePickerProps): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [courses, setCourses] = useState<ReportCourse[] | null>(null);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const cursor = cursors[cursors.length - 1] ?? null;

  // A different student restarts paging from the first page.
  useEffect(() => {
    setCursors([null]);
    setNonce((value) => value + 1);
  }, [studentId]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setError(null);
    setCourses(null);
    setNextCursor(null);
    parentReportsApi
      .fetchReportCourses(studentId, { limit: PAGE_LIMIT, cursor, signal: controller.signal })
      .then(({ data }) => {
        if (!active) return;
        setCourses(data.courses);
        setNextCursor(data.nextCursor);
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return;
        setCourses(null);
        setNextCursor(null);
        setError(err instanceof ParentReportsApiError ? err.code : 'SERVICE_ERROR');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [studentId, cursor, nonce]);

  const toggle = (courseId: string): void => {
    onChange(
      selected.includes(courseId)
        ? selected.filter((id) => id !== courseId)
        : selected.length < 50
          ? [...selected, courseId]
          : selected,
    );
  };

  return (
    <fieldset
      data-testid="report-course-picker"
      disabled={disabled}
      className="rounded-xl border border-border bg-surface p-4"
    >
      <legend className="px-2 text-sm font-extrabold text-ink">{tr('reportCoursesLabel', lang)}</legend>
      <p className="text-sm text-muted">{tr('scopeHint', lang)}</p>

      {error ? (
        <div className="mt-3">
          <Notice kind="error">{tr('coursesFailed', lang)}</Notice>
          <p className="text-sm font-mono text-muted" dir="ltr" data-testid="report-courses-error-code">
            {error}
          </p>
          <div className="mt-2">
            <Button variant="secondary" size="sm" onClick={() => setNonce((value) => value + 1)}>
              {tr('retry', lang)}
            </Button>
          </div>
        </div>
      ) : courses === null ? (
        <div className="mt-3">
          <Loading text={tr('loading', lang)} />
        </div>
      ) : courses.length === 0 ? (
        <p className="mt-3 text-sm text-muted" data-testid="report-courses-empty">
          {ar
            ? 'مفيش اشتراكات سارية حاليًا ينفع نعمل لها تقرير.'
            : 'No current memberships are eligible for a report.'}
        </p>
      ) : (
        <>
          <ul className="mt-3 grid gap-2">
            {courses.map((course) => {
              const checked = selected.includes(course.courseId);
              return (
                <li key={course.courseId}>
                  <label
                    className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-control border px-3 py-2 text-sm transition-colors ${
                      checked
                        ? 'border-admin/60 bg-admin-selected/50 text-ink'
                        : 'border-border bg-field/40 text-ink hover:border-admin-border'
                    }`}
                  >
                    <input
                      type="checkbox"
                      data-testid={`report-course-${course.courseId}`}
                      checked={checked}
                      disabled={!checked && selected.length >= 50}
                      onChange={() => toggle(course.courseId)}
                      className="h-5 w-5"
                    />
                    <span className="font-semibold">{course.title[lang]}</span>
                    {course.courseId === currentCourseId ? (
                      <span className="rounded-full border border-admin-border bg-admin-surface px-2 py-0.5 text-xs font-semibold text-admin">
                        {ar ? 'الكورس الحالي' : 'this course'}
                      </span>
                    ) : null}
                  </label>
                </li>
              );
            })}
          </ul>
          <nav
            aria-label={ar ? 'صفحات كورسات التقرير' : 'Report course pages'}
            className="mt-3 flex flex-wrap items-center gap-3 tabular-nums"
          >
            <p className="text-sm font-semibold text-muted">
              {tr('coursesPageLabel', lang)}{' '}
              {new Intl.NumberFormat(ar ? 'ar-EG' : 'en-GB').format(cursors.length)}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="report-courses-previous"
              disabled={cursors.length <= 1}
              disabledReason={tr('firstPage', lang)}
              onClick={() =>
                setCursors((current) => (current.length > 1 ? current.slice(0, -1) : current))
              }
            >
              <IconArrowStart size={15} />
              <span>{tr('previous', lang)}</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="report-courses-next"
              disabled={nextCursor === null}
              disabledReason={tr('lastPage', lang)}
              onClick={() => {
                if (nextCursor !== null) setCursors((current) => [...current, nextCursor]);
              }}
            >
              <span>{tr('next', lang)}</span>
              <IconArrowEnd size={15} />
            </Button>
          </nav>
        </>
      )}
      <p className="mt-2.5 text-xs text-muted">{tr('paginationNote', lang)}</p>
      {selected.length >= 50 ? (
        <p className="mt-2 text-sm font-semibold text-pending-fg" role="status">
          {ar
            ? 'الحد الأقصى ٥٠ كورس في التقرير الواحد. تقدر تعمل تقرير تاني لباقي الكورسات.'
            : 'Choose up to 50 courses per report. Generate another report for the remaining courses.'}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-muted">
        {tr('scopeCourseOnly', lang)} · {tr('scopeCombined', lang)}
      </p>
      <p className="mt-2 text-xs text-muted">{copy.adminOnly[lang]}</p>
    </fieldset>
  );
}
