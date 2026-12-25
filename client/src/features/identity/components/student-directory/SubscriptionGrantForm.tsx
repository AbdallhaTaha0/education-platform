import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../auth';
import { Button } from '../../../../components/ui/Button';
import { textInputClassName } from '../../../../components/ui/Field';
import { FayqSelect } from '../../../../components/ui/FayqSelect';

interface CourseOption {
  id: string;
  titleAr: string;
  titleEn: string;
}

interface SubscriptionGrantFormProps {
  studentId: string;
  ar: boolean;
  notice: string;
  onNotice: (message: string) => void;
  onGranted: () => Promise<void>;
}

export function SubscriptionGrantForm({
  studentId,
  ar,
  notice,
  onNotice,
  onGranted,
}: SubscriptionGrantFormProps): JSX.Element {
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [courseId, setCourseId] = useState('');
  const [days, setDays] = useState('30');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCourseId('');
    setDays('30');
    setReason('');
  }, [studentId]);

  useEffect(() => {
    if (courses.length > 0) return;
    void apiFetch<{ data: { courses: CourseOption[] } }>(
      '/admin/catalog/courses?page=1&pageSize=100',
      { retryOnAuth: true },
    )
      .then((res) => setCourses(res.data.courses ?? []))
      .catch(() => undefined);
  }, [courses.length]);

  async function submit(): Promise<void> {
    if (busy || !courseId || !reason.trim()) return;
    setBusy(true);
    onNotice('');
    try {
      await apiFetch(`/admin/ops/students/${studentId}/grant-access`, {
        method: 'POST',
        retryOnAuth: true,
        body: {
          courseId,
          days: days.trim() ? Number(days) : null,
          reason: reason.trim(),
        },
      });
      setReason('');
      onNotice(ar ? 'تم منح أو تمديد الاشتراك بنجاح.' : 'Access granted or extended.');
      await onGranted();
    } catch {
      onNotice(ar ? 'تعذر منح الاشتراك. تأكد من البيانات وجرّب تاني.' : 'Failed to grant access.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-field/40 p-3.5">
      <p className="font-bold text-ink">
        {ar ? 'منح أو تمديد اشتراك يدوي' : 'Manual grant or extension'}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <FayqSelect
          ariaLabel={ar ? 'اختار الكورس' : 'Select course'}
          value={courseId}
          onChange={setCourseId}
          options={[
            { value: '', label: ar ? 'اختار الكورس…' : 'Select course…' },
            ...courses.map((c) => ({ value: c.id, label: ar ? c.titleAr : c.titleEn })),
          ]}
        />
        <input
          type="number"
          aria-label={ar ? 'عدد الأيام' : 'Days'}
          min={1}
          max={3650}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          placeholder={ar ? 'عدد الأيام (مثال 30)' : 'Days (e.g. 30)'}
          className={textInputClassName(false, 'tabular-nums')}
        />
      </div>
      <input
        type="text"
        aria-label={ar ? 'سبب المنح' : 'Audit reason'}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={ar ? 'السبب (مثال: دفع نقدي / منحة)...' : 'Audit reason (e.g. cash / scholarship)…'}
        className={textInputClassName(false)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="admin"
          disabled={busy || !courseId || !reason.trim()}
          onClick={() => void submit()}
        >
          {busy
            ? ar ? 'جاري التنفيذ…' : 'Saving…'
            : ar ? 'تأكيد المنح / التمديد' : 'Confirm grant'}
        </Button>
        {notice ? (
          <span role="status" className="text-xs font-bold text-primary-strong">
            {notice}
          </span>
        ) : null}
      </div>
    </div>
  );
}
