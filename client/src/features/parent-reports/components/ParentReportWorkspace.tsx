/** Compact click-only report handoff; text remains transient. */
import { useEffect, useState } from 'react';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { IconChevronDown, IconExternalLink } from '../../../components/ui/Icons';
import { tr, type CopyKey } from '../copy';
import { useParentReportHandoff, type HandoffNote, type OpenedReportSelection } from '../useParentReportHandoff';
import { isSameSelection } from '../session';
import type { ReportType } from '../types';
import { ReportCoursePicker } from './ReportCoursePicker';

const noteCopy: Record<Exclude<HandoffNote, null>, CopyKey> = {
  OPENED: 'whatsappOpened',
  POPUP_BLOCKED: 'popupBlocked',
  PART_TOO_LONG: 'partTooLong',
  CONTACT_CHANGED: 'contactChanged',
  CONTACT_MISSING: 'contactMissing',
  CONTACT_UNVERIFIED: 'contactUnverified',
  COPIED: 'copied',
  COPY_FAILED: 'copyFailed',
};

export interface ParentReportWorkspaceProps {
  courseId: string;
  studentId: string;
  studentName: string;
  guardianContactAvailable: boolean;
  onReportOpened?: (selection: OpenedReportSelection) => void;
}

export function ParentReportWorkspace({
  courseId,
  studentId,
  studentName,
  guardianContactAvailable,
  onReportOpened,
}: ParentReportWorkspaceProps): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const handoff = useParentReportHandoff(onReportOpened);
  const [reportType, setReportType] = useState<ReportType>('WEEK');
  const [courseIds, setCourseIds] = useState<string[]>([courseId]);
  const [showCourses, setShowCourses] = useState(false);
  const busy = handoff.generating;

  useEffect(() => {
    setCourseIds([courseId]);
  }, [courseId, studentId]);

  const selectionKey = studentId + '|' + [...courseIds].sort().join(',');
  useEffect(() => {
    if (handoff.state.studentId !== null && !isSameSelection(handoff.state, { studentId, courseIds })) {
      handoff.dispose();
    }
    // Selection guards cancel pending generation/contact requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, handoff.state.studentId]);

  useEffect(() => {
    if (
      handoff.state.reportType &&
      (handoff.state.reportType !== reportType || handoff.state.language !== lang)
    ) {
      handoff.dispose();
    }
  }, [reportType, lang, handoff.state.reportType, handoff.state.language, handoff.dispose]);

  const parts = handoff.state.parts.filter((part) => part.text);

  return (
    <section
      aria-labelledby="parent-report-heading"
      data-testid="parent-report-workspace"
      className="rounded-card border border-admin-border bg-admin-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 id="parent-report-heading" className="text-base font-extrabold text-ink">
            {studentName}
          </h3>
          <p className="mt-0.5 text-xs font-semibold text-admin">
            {ar ? 'تقرير ولي الأمر' : 'Parent report'}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-end gap-2.5 sm:w-auto">
          <div className="min-w-32 flex-1 text-sm font-semibold text-ink sm:flex-none">
            <label htmlFor="parent-report-type-picker" className="mb-1 block">
              {ar ? 'فترة التقرير' : 'Period'}
            </label>
            <FayqSelect
              id="parent-report-type-picker"
              testId="report-type-picker"
              size="sm"
              value={reportType}
              disabled={busy}
              ariaLabel={ar ? 'فترة التقرير' : 'Period'}
              onChange={(next) => setReportType(next as ReportType)}
              options={[
                { value: 'WEEK', label: ar ? 'أسبوع' : 'One week' },
                { value: 'TWO_WEEKS', label: ar ? 'أسبوعين' : 'Two weeks' },
                { value: 'FOUR_WEEKS', label: ar ? 'شهر (٤ أسابيع)' : 'Month (4 weeks)' },
              ]}
            />
          </div>
          <Button
            type="button"
            variant="admin"
            size="sm"
            data-testid="generate-and-open-whatsapp"
            disabledReason=""
            aria-describedby={!guardianContactAvailable ? 'guardian-contact-warning' : undefined}
            disabled={busy || !studentId || courseIds.length === 0 || !guardianContactAvailable}
            onClick={() =>
              handoff.generateAndSend({
                studentId,
                courseIds,
                reportType,
                language: lang,
                format: 'SHORT',
              })
            }
          >
            <IconExternalLink size={16} />
            <span>{busy ? (ar ? 'جاري التجهيز…' : 'Preparing…') : ar ? 'فتح في واتساب' : 'Open in WhatsApp'}</span>
          </Button>
          {busy ? (
            <Button type="button" variant="secondary" size="sm" data-testid="cancel-generation" onClick={handoff.dispose}>
              {tr('cancel', lang)}
            </Button>
          ) : null}
        </div>
      </div>

      {!guardianContactAvailable ? (
        <p id="guardian-contact-warning" className="mt-2.5 text-sm font-semibold text-error-fg">
          {ar ? 'أضف رقم ولي الأمر الأول عشان تقدر تبعت التقرير.' : 'Add a guardian number to send the report.'}
        </p>
      ) : null}

      <div className="mt-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={showCourses}
          disabled={busy}
          onClick={() => setShowCourses((value) => !value)}
        >
          <span className="tabular-nums">
            {ar ? 'تضمين كورسات تانية' : 'Include other courses'}
            {courseIds.length > 1 ? ' (' + courseIds.length + ')' : ''}
          </span>
          <IconChevronDown
            size={15}
            className={`transition-transform duration-150 ${showCourses ? 'rotate-180' : ''}`}
          />
        </Button>
      </div>

      {showCourses ? (
        <div className="mt-3">
          <ReportCoursePicker
            studentId={studentId}
            currentCourseId={courseId}
            selected={courseIds}
            onChange={setCourseIds}
            disabled={busy}
          />
        </div>
      ) : null}

      {handoff.note ? (
        <p className="mt-2.5 text-sm font-semibold text-ink" data-testid="handoff-note" role="status">
          {tr(noteCopy[handoff.note], lang)}
        </p>
      ) : null}
      {handoff.state.error ? (
        <p className="mt-2.5 text-sm font-semibold text-error-fg" role="alert">
          {ar ? 'ما قدرناش نجهّز التقرير دلوقتي. جرّب تاني.' : 'Could not prepare the report. Try again.'}
        </p>
      ) : null}

      {parts.length > 0 ? (
        <div className="mt-3 space-y-3" data-testid="report-parts">
          {parts.map((part) => (
            <div key={part.index} className="rounded-xl border border-border bg-surface p-3">
              <pre
                data-testid={'report-text-' + part.index}
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
                className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-control bg-field p-3 text-sm text-ink"
              >
                {part.text}
              </pre>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid={'copy-part-' + part.index}
                  onClick={() => void handoff.copyPart(part.index)}
                >
                  {ar ? 'نسخ الرسالة' : 'Copy message'}
                </Button>
                <Button
                  type="button"
                  variant="admin"
                  size="sm"
                  data-testid={'manual-open-part-' + part.index}
                  disabledReason=""
                  disabled={!handoff.canHandOff}
                  onClick={() => handoff.openPartManually(part.index)}
                >
                  <IconExternalLink size={15} />
                  <span>{ar ? 'فتح واتساب' : 'Open WhatsApp'}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid="dispose-report"
                  onClick={handoff.dispose}
                >
                  {tr('cancel', lang)}
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
