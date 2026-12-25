import { Button } from '../../../components/ui/Button';
import { StatusBadge } from '../../../components/ui/Badge';
import { textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { IconArrowEnd, IconArrowStart, IconClose } from '../../../components/ui/Icons';
import { submissionStateLabel, submissionStateTone } from './helpers';
import type { Page, Summary } from './types';

interface SubmissionListPanelProps {
  page: Page;
  shown: Summary[];
  selected: string | null;
  search: string;
  result: string;
  cursors: Array<string | null>;
  newIds: Set<string>;
  currentUserId?: string;
  ar: boolean;
  label: (a: string, e: string) => string;
  onSearchChange: (value: string) => void;
  onResultChange: (value: string) => void;
  onClearFilters: () => void;
  onOpenSubmission: (id: string) => void;
  onPrevPage: () => void;
  onNextPage: (cursor: string) => void;
}

export function SubmissionListPanel({
  page,
  shown,
  selected,
  search,
  result,
  cursors,
  newIds,
  currentUserId,
  ar,
  label,
  onSearchChange,
  onResultChange,
  onClearFilters,
  onOpenSubmission,
  onPrevPage,
  onNextPage,
}: SubmissionListPanelProps): JSX.Element {
  return (
    <>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-4">
        <label className="min-w-[200px] flex-1 text-sm font-semibold text-ink">
          {label('ابحث باسم الطالب أو بريده في الصفحة دي', 'Find a student on this page')}
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className={`${textInputClassName(false)} mt-1.5`}
          />
        </label>
        <label className="min-w-[180px] text-sm font-semibold text-ink">
          {label('تصفية بالنتيجة', 'Result on this page')}
          <FayqSelect
            value={result}
            onChange={onResultChange}
            className="mt-1.5"
            options={[
              { value: '', label: label('كل النتائج', 'All results') },
              ...['PENDING_REVIEW', 'CORRECT', 'INCORRECT', 'ERROR'].map((s) => ({
                value: s,
                label: submissionStateLabel(s, label),
              })),
            ]}
          />
        </label>
        <Button variant="secondary" size="sm" onClick={onClearFilters}>
          <IconClose size={15} />
          <span>{label('مسح التصفية', 'Clear filters')}</span>
        </Button>
      </div>
      <p className="text-sm text-muted">
        {label(
          'البحث والتصفية بيشتغلوا على الـ ١٠ حلول اللي في الصفحة الحالية بس. استخدم «التالي» عشان تشوف باقي الصفحات.',
          'Search and result filters cover only the ten submissions on this page. Use Next to review other pages.',
        )}
      </p>
      {page.submissions.length && !shown.length ? (
        <p className="text-sm text-muted">
          {label(
            'مفيش حلول مطابقة في الصفحة دي. امسح التصفية أو روح لصفحة تانية.',
            'No matches on this page. Clear filters or try another page.',
          )}
        </p>
      ) : null}
      {!page.submissions.length ? (
        <p className="text-sm text-muted">{label('مفيش حلول اتبعتت لحد دلوقتي.', 'No submissions yet.')}</p>
      ) : (
        <>
          <ul className="space-y-2.5 md:hidden">
            {shown.map((s) => {
              const isPending = s.state === 'PENDING_REVIEW';
              const isNew = newIds.has(s.id);
              return (
                <li
                  key={s.id}
                  className={`rounded-xl border p-3.5 text-sm ${
                    selected === s.id
                      ? 'border-admin-border bg-admin-selected/60'
                      : isPending
                        ? 'border-pending-fg/45 bg-pending-bg/25'
                        : 'border-border bg-surface'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-bold text-ink">{s.student.displayName}</p>
                        {isNew ? (
                          <span className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold text-primary-ink">
                            {label('جديد', 'New')}
                          </span>
                        ) : null}
                      </div>
                      <p dir="ltr" className="truncate font-mono text-xs text-muted">
                        {s.student.email}
                      </p>
                    </div>
                    <StatusBadge tone={submissionStateTone(s.state)} text={submissionStateLabel(s.state, label)} />
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
                    <span>{new Date(s.createdAt).toLocaleString(ar ? 'ar-EG' : 'en')}</span>
                    <Button
                      variant={selected === s.id ? 'admin' : 'secondary'}
                      size="sm"
                      aria-pressed={selected === s.id}
                      onClick={() => onOpenSubmission(s.id)}
                    >
                      {label('عرض الحل', 'View answer')}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface md:block">
            <table className="w-full text-start text-sm">
              <thead className="bg-field text-xs font-bold text-muted">
                <tr>
                  {[
                    label('الطالب', 'Student'),
                    label('التاريخ', 'Date'),
                    label('النتيجة', 'Result'),
                    label('النسخة', 'Revision'),
                    label('التفاصيل', 'Details'),
                  ].map((h) => (
                    <th key={h} scope="col" className="p-3 text-start">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((s) => {
                  const isPending = s.state === 'PENDING_REVIEW';
                  const isNew = newIds.has(s.id);
                  return (
                    <tr
                      key={s.id}
                      data-testid="submission-row"
                      data-submission-id={s.id}
                      className={`transition-colors ${
                        selected === s.id
                          ? 'bg-admin-selected/60'
                          : isPending
                            ? 'bg-pending-bg/25 hover:bg-pending-bg/40'
                            : 'hover:bg-field/40'
                      }`}
                    >
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-ink">{s.student.displayName}</p>
                          {isNew ? (
                            <span
                              data-testid={`submission-new-${s.id}`}
                              className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold text-primary-ink"
                            >
                              {label('جديد', 'New')}
                            </span>
                          ) : null}
                        </div>
                        <p dir="ltr" className="font-mono text-xs text-muted">
                          {s.student.email}
                        </p>
                      </td>
                      <td className="p-3 tabular-nums text-muted">
                        {new Date(s.createdAt).toLocaleString(ar ? 'ar-EG' : 'en')}
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge tone={submissionStateTone(s.state)} text={submissionStateLabel(s.state, label)} />
                          {s.reviewClaim ? (
                            <span className="inline-flex rounded-full border border-admin-border bg-admin-selected px-2 py-0.5 text-[11px] font-bold text-admin">
                              {s.reviewClaim.adminId === currentUserId
                                ? label('قيد مراجعتك', 'Claimed by you')
                                : label(`بواسطة ${s.reviewClaim.adminName}`, `By ${s.reviewClaim.adminName}`)}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="p-3 font-bold tabular-nums text-ink">{s.version.version}</td>
                      <td className="p-3">
                        <Button
                          variant={selected === s.id ? 'admin' : 'secondary'}
                          size="sm"
                          aria-pressed={selected === s.id}
                          onClick={() => onOpenSubmission(s.id)}
                        >
                          {label('عرض الحل', 'View answer')}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <nav
        aria-label={label('صفحات الحلول', 'Submission pages')}
        className="flex flex-wrap items-center gap-3 tabular-nums"
      >
        <Button
          variant="secondary"
          size="sm"
          disabled={cursors.length === 1}
          disabledReason={{
            ar: 'دي أول صفحة في الحلول.',
            en: 'You are on the first page of submissions.',
          }}
          onClick={onPrevPage}
        >
          <IconArrowStart size={15} />
          <span>{label('السابق', 'Previous')}</span>
        </Button>
        <span className="text-sm font-semibold text-muted">
          {label('صفحة', 'Page')} {cursors.length}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={!page.nextCursor}
          disabledReason={{
            ar: 'مفيش صفحات تانية من الحلول.',
            en: 'There are no more pages of submissions.',
          }}
          onClick={() => {
            if (page.nextCursor) onNextPage(page.nextCursor);
          }}
        >
          <span>{label('التالي', 'Next')}</span>
          <IconArrowEnd size={15} />
        </Button>
      </nav>
    </>
  );
}
