import { useEffect, useState } from 'react';
import { useLang } from '../../i18n';
import { assessmentApi, errorLabel } from './api';
import { ModeTabs } from '../ide/ModeTabs';
import type { IDEMode } from '../ide/types';
import { Notice } from '../../components/ui/Notice';
import { IconArrowEnd, IconBook, IconCheck, IconEdit, IconLock } from '../../components/ui/Icons';
import { useCodingIde } from '../../features';

export function LessonAssessments({ lessonId }: { lessonId: string }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const codingEnabled = useCodingIde();
  const [mode, setMode] = useState<IDEMode>('javascript');
  const [items, setItems] = useState<
    Array<{ id: string; ide?: IDEMode; titleAr: string; titleEn: string; required: boolean; passed: boolean }>
  >([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void assessmentApi<{ assessments: typeof items }>(`/assessments/lessons/${lessonId}`)
      .then((r) => {
        if (active) setItems(r.assessments);
      })
      .catch((e) => {
        if (active) setError(errorLabel(e, ar));
      });
    return () => {
      active = false;
    };
  }, [lessonId, ar]);

  const distinctModes = Array.from(new Set(items.map((a) => a.ide).filter((m): m is IDEMode => Boolean(m))));
  const showModeTabs = codingEnabled && distinctModes.length > 1;
  const visibleItems = showModeTabs ? items.filter((a) => (a.ide ?? 'javascript') === mode) : items;

  return (
    <section className="mt-5 rounded-card border border-border bg-surface p-4 sm:p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
          <IconEdit size={18} className="text-primary-strong" />
          <span>{ar ? 'الواجبات والاختبارات' : 'Assignments and quizzes'}</span>
        </h2>
        {!error && visibleItems.length > 0 ? (
          <span className="inline-flex min-w-[28px] items-center justify-center rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-muted">
            {visibleItems.length}
          </span>
        ) : null}
      </div>

      {showModeTabs ? (
        <ModeTabs value={mode} onChange={setMode} label={ar ? 'نوع الاختبار' : 'Assessment IDE type'} />
      ) : null}

      {error ? <Notice kind="error">{error}</Notice> : null}

      {visibleItems.length === 0 && !error ? (
        <p className="rounded-control border border-dashed border-border bg-field/40 px-3.5 py-4 text-sm text-muted">
          {ar ? 'لا توجد واجبات أو اختبارات منشورة لهذا الدرس حاليًا.' : 'No published assessments for this lesson.'}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {visibleItems.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-border bg-field/60 p-3.5 transition-colors hover:border-border-strong"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-bold text-ink sm:text-base">
                  {ar ? a.titleAr : a.titleEn}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      a.required
                        ? 'border-pending-fg/40 bg-pending-bg text-pending-fg'
                        : 'border-border bg-surface text-muted'
                    }`}
                  >
                    {a.required ? <IconLock size={12} /> : <IconBook size={12} />}
                    <span>{a.required ? (ar ? 'اختبار مطلوب' : 'Required') : ar ? 'اختبار اختياري' : 'Optional'}</span>
                  </span>
                  {a.passed ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success-fg/40 bg-success-bg px-2.5 py-0.5 text-xs font-bold text-success-fg">
                      <IconCheck size={12} />
                      <span>{ar ? 'تم الاجتياز' : 'Passed'}</span>
                    </span>
                  ) : null}
                </div>
              </div>
              <a
                href={`#/assessment/${a.id}`}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-control bg-primary px-4 py-2 text-sm font-extrabold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
              >
                <span>{a.passed ? (ar ? 'عرض النتيجة' : 'View result') : ar ? 'ابدأ الحل' : 'Solve'}</span>
                <IconArrowEnd size={15} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
