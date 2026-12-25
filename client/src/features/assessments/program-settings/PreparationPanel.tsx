import { useEffect, useState } from 'react';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Notice } from '../../../components/ui/Notice';
import { assessmentApi, errorLabel } from '../api';

interface Preparation {
  state: string;
  error?: string | null;
  result?: Array<{
    questionId: string;
    tests: Array<{ input: string; output: string }>;
  }> | null;
}

export function PreparationPanel({
  assessmentId,
  onPublish,
}: {
  assessmentId: string;
  onPublish?: () => void;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, b: string): string => (ar ? a : b);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Preparation | null>(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [reviewed, setReviewed] = useState(false);
  const [requesting, setRequesting] = useState(false);

  async function prepare(): Promise<void> {
    if (
      requesting ||
      status?.state === 'PENDING' ||
      status?.state === 'RUNNING'
    )
      return;
    setRequesting(true);
    setError('');
    setReviewed(false);
    try {
      const next = await assessmentApi<Preparation>(
        `/admin/assessments/${assessmentId}/prepare`,
        'POST',
        {},
      );
      setStatus(next);
      setOpen(true);
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(errorLabel(e, ar));
    } finally {
      setRequesting(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async (): Promise<void> => {
      try {
        const next = await assessmentApi<Preparation>(
          `/admin/assessments/${assessmentId}/preparation`,
        );
        if (!active) return;
        setStatus(next);
        setError('');
        if (next.state !== 'READY') setReviewed(false);
        if (['PENDING', 'RUNNING'].includes(next.state))
          timer = setTimeout(() => void poll(), 1500);
      } catch (e) {
        if (active) setError(errorLabel(e, ar));
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, assessmentId, ar, refresh]);

  return (
    <div data-testid="program-preparation" className="basis-full space-y-2">
      <p className="text-sm font-semibold">
        {label(
          'مسودة محفوظة ← تحضير ← مراجعة ← نشر. أي تعديل يحتاج تحضيرًا جديدًا.',
          'Saved draft → Prepare → Review → Publish. Draft edits need fresh preparation.',
        )}
      </p>
      <FormActions className="mt-2">
        <Button
          variant="secondary"
          disabled={
            requesting ||
            status?.state === 'PENDING' ||
            status?.state === 'RUNNING'
          }
          disabledReason={{
            ar: 'جارٍ تحضير الاختبارات. انتظر ظهور النتيجة.',
            en: 'Tests are being prepared. Wait for the result.',
          }}
          onClick={() => void prepare()}
        >
          {label('تحضير ومراجعة الاختبارات', 'Prepare and review tests')}
        </Button>
      </FormActions>
      {error && open ? (
        <FormActions className="mt-2">
          <Button
            variant="secondary"
            onClick={() => {
              setError('');
              setRefresh((n) => n + 1);
            }}
          >
            {label('تحديث حالة التحضير', 'Refresh preparation status')}
          </Button>
        </FormActions>
      ) : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      {open && status?.state === 'FAILED' ? (
        <Notice kind="error" key={refresh}>
          {label(
            'فشل تحضير الاختبارات. راجع الحل المرجعي ومولّد المدخلات والأمثلة، ثم أعد المحاولة.',
            'Test preparation failed. Check the reference solution, input generator and samples, then try again.',
          )}
        </Notice>
      ) : null}
      {open && status ? (
        <div aria-live="polite">
          <p>
            {status.state === 'READY'
              ? label('الاختبارات جاهزة للنشر', 'Tests ready to publish')
              : status.state === 'FAILED'
                ? label(
                    'فشل التحضير. راجع الحل والمولّد والأمثلة.',
                    'Preparation failed. Check the reference, generator and examples.',
                  )
                : status.state === 'UNPREPARED'
                  ? label(
                      'المسودة الحالية تحتاج تحضير الاختبارات.',
                      'The current draft needs test preparation.',
                    )
                  : label('جارٍ تحضير الاختبارات…', 'Preparing tests…')}
            {status.error ? ` (${status.error})` : ''}
          </p>
          {status.result && status.state === 'READY' ? (
            <details
              onToggle={(e) => {
                if (e.currentTarget.open) setReviewed(true);
              }}
            >
              <summary>
                {label('مراجعة الاختبارات الخاصة', 'Review private tests')}
              </summary>
              {status.result.map((q) => (
                <div key={q.questionId}>
                  {q.tests.map((t, i) => (
                    <div
                      key={i}
                      className="my-2 grid gap-2 rounded-control border border-border p-3 md:grid-cols-2"
                    >
                      <pre dir="ltr" className="overflow-auto">
                        {t.input}
                      </pre>
                      <pre dir="ltr" className="overflow-auto">
                        {t.output}
                      </pre>
                    </div>
                  ))}
                </div>
              ))}
            </details>
          ) : null}
        </div>
      ) : null}
      {onPublish ? (
        <>
          <FormActions className="mt-2">
            <Button
              disabled={status?.state !== 'READY' || !reviewed}
              disabledReason={
                status?.state !== 'READY'
                  ? {
                      ar: 'حضّر اختبارات المسودة الحالية أولًا.',
                      en: 'Prepare tests for the current draft first.',
                    }
                  : {
                      ar: 'افتح مراجعة الاختبارات الخاصة قبل النشر.',
                      en: 'Open the private-test review before publishing.',
                    }
              }
              onClick={onPublish}
            >
              {label('نشر النسخة', 'Publish revision')}
            </Button>
          </FormActions>
          <p className="text-sm text-muted">
            {status?.state !== 'READY'
              ? label(
                  'حضّر اختبارات المسودة الحالية أولًا.',
                  'Prepare tests for the current draft first.',
                )
              : !reviewed
                ? label(
                    'افتح مراجعة الاختبارات الخاصة قبل النشر.',
                    'Open the private-test review before publishing.',
                  )
                : label(
                    'جاهز للنشر؛ يتحقق الخادم من مطابقة الاختبارات للمسودة.',
                    'Ready to publish; the server checks the exact draft fingerprint.',
                  )}
          </p>
        </>
      ) : null}
    </div>
  );
}
