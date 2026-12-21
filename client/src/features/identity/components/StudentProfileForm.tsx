import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch, ApiError, useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { Notice, Loading } from '../../../components/ui/Notice';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';
import {
  StudentDetailsFields,
  emptyStudentDetails,
  studentDataError,
  type StudentDetails,
} from './StudentDetailsFields';

interface Profile extends Omit<StudentDetails, 'nationalId'> {
  displayName?: string;
  nationalIdMasked: string | null;
  version: number;
  complete: boolean;
}

export function StudentProfileForm({ studentId }: { studentId?: string }): JSX.Element {
  const { lang } = useLang();
  const { reload } = useAuth();
  const ar = lang === 'ar';
  const admin = Boolean(studentId);
  const path = admin ? `/admin/students/${studentId}/profile` : '/auth/student-profile';
  const [profile, setProfile] = useState<Profile | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [value, setValue] = useState<StudentDetails>({ ...emptyStudentDetails });
  const [baseline, setBaseline] = useState('');
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<string>();
  const [errorCode, setErrorCode] = useState<string>();
  const [success, setSuccess] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);

  const snapshot = JSON.stringify({ value, displayName: admin ? displayName : '' });
  const dirty = !!baseline && snapshot !== baseline;
  useUnsavedChanges(
    dirty,
    ar
      ? 'توجد بيانات طالب غير محفوظة. هل تريد المغادرة؟'
      : 'You have unsaved student details. Leave without saving?',
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void apiFetch<{ data: Profile }>(path)
      .then((r) => {
        if (!active) return;
        const next = { ...emptyStudentDetails, ...r.data, nationalId: '' };
        const nextName = r.data.displayName ?? '';
        setProfile(r.data);
        setDisplayName(nextName);
        setValue(next);
        setBaseline(JSON.stringify({ value: next, displayName: admin ? nextName : '' }));
      })
      .catch(() => {
        if (active) setError(ar ? 'تعذر تحميل بيانات الطالب.' : 'Could not load student details.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path, retry, admin]);

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || !profile || !event.currentTarget.reportValidity()) return;
    setBusy(true);
    setError('');
    setSuccess(false);
    setErrorField(undefined);
    setErrorCode(undefined);

    const body: Record<string, unknown> = { version: profile.version };
    if (admin && displayName.trim() !== (profile.displayName ?? '').trim()) {
      body.displayName = displayName;
    }
    for (const key of ['parentPhone', 'schoolYear', 'governorate', 'schoolName'] as const) {
      if (key === 'parentPhone' && !admin && profile.parentPhone) continue;
      if (value[key] !== profile[key] || (!admin && !profile.complete)) {
        body[key] = value[key];
      }
    }
    if (value.nationalId) body.nationalId = value.nationalId;

    try {
      const r = await apiFetch<{ data: Profile }>(path, { method: 'PATCH', body });
      const next = { ...emptyStudentDetails, ...r.data, nationalId: '' };
      const nextName = r.data.displayName ?? displayName;
      setProfile(r.data);
      setDisplayName(nextName);
      setValue(next);
      setBaseline(JSON.stringify({ value: next, displayName: admin ? nextName : '' }));
      setSuccess(true);
      if (!admin) {
        void reload();
      }
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setErrorCode(code);
      setError(studentDataError(code, ar));
      if (err instanceof ApiError) {
        setErrorField((err.details as { field?: string } | undefined)?.field);
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <Loading text={ar ? 'تحميل بيانات الطالب…' : 'Loading student details…'} />;
  }

  return (
    <section
      className={admin ? 'my-5 border-t border-border pt-5' : ''}
      data-testid="student-profile-form"
      data-dirty={dirty}
    >
      {error ? <Notice kind="error">{error}</Notice> : null}
      {success ? (
        <Notice kind="success">{ar ? 'تم حفظ بيانات الطالب.' : 'Student details saved.'}</Notice>
      ) : null}
      {!profile ? (
        <Button variant="secondary" onClick={() => setRetry((n) => n + 1)}>
          {ar ? 'إعادة المحاولة' : 'Retry'}
        </Button>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">
            {profile.complete
              ? ar
                ? 'بيانات الطالب مكتملة.'
                : 'Student details are complete.'
              : ar
                ? 'يمكن استكمال هذه البيانات اختياريًا دون التأثير على اشتراكاتك في الدورات. الحقول المعلّمة بـ (*) مطلوبة عند الحفظ.'
                : 'You can complete these details voluntarily; course access is unchanged. Fields marked * are required when saving.'}
          </p>
          <form onSubmit={(e) => void save(e)}>
            {admin ? (
              <div className="mb-4">
                <Field
                  id="admin-student-display-name"
                  label={ar ? 'الاسم بالكامل' : 'Display name'}
                  error={errorField === 'displayName' ? studentDataError(errorCode, ar) : undefined}
                >
                  <input
                    id="admin-student-display-name"
                    name="displayName"
                    required
                    minLength={2}
                    maxLength={100}
                    disabled={busy}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className={textInputClassName(errorField === 'displayName')}
                  />
                </Field>
              </div>
            ) : null}
            <StudentDetailsFields
              prefix={admin ? 'admin-student' : 'profile-student'}
              value={value}
              onChange={setValue}
              maskedId={profile.nationalIdMasked}
              lockedParentPhone={!admin ? profile.parentPhone || null : null}
              admin={admin}
              disabled={busy}
              errorField={errorField}
              errorCode={errorCode}
            />
            {!dirty && !busy ? (
              <p className="mt-4 text-sm font-medium text-ink/80">
                {ar
                  ? 'يتفعّل زر الحفظ تلقائيًا عند تعديل أي من البيانات أعلاه.'
                  : 'Save activates automatically once you modify any detail above.'}
              </p>
            ) : null}
            <FormActions className={!dirty && !busy ? 'mt-3' : undefined}>
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !dirty}
                disabledReason={
                  ar
                    ? 'عدّل أحد الحقول أولًا لتفعيل زر الحفظ.'
                    : 'Edit any field first to enable saving.'
                }
              >
                {ar ? 'حفظ بيانات الطالب' : 'Save student details'}
              </Button>
              {errorCode === 'PROFILE_CHANGED' ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    if (!dirty) setRetry((n) => n + 1);
                    else setConfirmReload(true);
                  }}
                >
                  {ar ? 'إعادة تحميل البيانات' : 'Reload details'}
                </Button>
              ) : null}
            </FormActions>
          </form>
        </>
      )}
      <ConfirmDialog
        open={confirmReload}
        title={ar ? 'إعادة تحميل البيانات' : 'Reload details'}
        body={
          ar
            ? 'إعادة التحميل ستستبدل التعديلات غير المحفوظة. متابعة؟'
            : 'Reload will replace unsaved edits. Continue?'
        }
        confirmLabel={ar ? 'متابعة' : 'Continue'}
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onConfirm={() => {
          setConfirmReload(false);
          setRetry((n) => n + 1);
        }}
        onCancel={() => setConfirmReload(false)}
      />
    </section>
  );
}
