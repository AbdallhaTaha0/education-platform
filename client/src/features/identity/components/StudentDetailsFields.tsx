import { useLang } from '../../../i18n';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { IconShield, IconUser } from '../../../components/ui/Icons';

export interface StudentDetails {
  nationalId: string;
  parentPhone: string;
  schoolYear: string;
  governorate: string;
  schoolName: string;
}

export const emptyStudentDetails: StudentDetails = {
  nationalId: '',
  parentPhone: '',
  schoolYear: '',
  governorate: '',
  schoolName: '',
};

const years = [
  ['SECONDARY_1', 'الصف الأول الثانوي', 'First secondary'],
  ['SECONDARY_2', 'الصف الثاني الثانوي', 'Second secondary'],
];

const governorates = [
  ['CAIRO', 'القاهرة', 'Cairo'],
  ['GIZA', 'الجيزة', 'Giza'],
  ['ALEXANDRIA', 'الإسكندرية', 'Alexandria'],
  ['DAKAHLIA', 'الدقهلية', 'Dakahlia'],
  ['RED_SEA', 'البحر الأحمر', 'Red Sea'],
  ['BEHEIRA', 'البحيرة', 'Beheira'],
  ['FAYOUM', 'الفيوم', 'Fayoum'],
  ['GHARBIA', 'الغربية', 'Gharbia'],
  ['ISMAILIA', 'الإسماعيلية', 'Ismailia'],
  ['MENOUFIA', 'المنوفية', 'Menoufia'],
  ['MINYA', 'المنيا', 'Minya'],
  ['QALYUBIA', 'القليوبية', 'Qalyubia'],
  ['NEW_VALLEY', 'الوادي الجديد', 'New Valley'],
  ['SUEZ', 'السويس', 'Suez'],
  ['ASWAN', 'أسوان', 'Aswan'],
  ['ASSIUT', 'أسيوط', 'Assiut'],
  ['BENI_SUEF', 'بني سويف', 'Beni Suef'],
  ['PORT_SAID', 'بورسعيد', 'Port Said'],
  ['DAMIETTA', 'دمياط', 'Damietta'],
  ['SHARQIA', 'الشرقية', 'Sharqia'],
  ['SOUTH_SINAI', 'جنوب سيناء', 'South Sinai'],
  ['KAFR_EL_SHEIKH', 'كفر الشيخ', 'Kafr El Sheikh'],
  ['MATROUH', 'مطروح', 'Matrouh'],
  ['LUXOR', 'الأقصر', 'Luxor'],
  ['QENA', 'قنا', 'Qena'],
  ['NORTH_SINAI', 'شمال سيناء', 'North Sinai'],
  ['SOHAG', 'سوهاج', 'Sohag'],
  ['OTHER', 'أخرى / خارج مصر', 'Other / outside Egypt'],
];

export function studentDataError(code: string | undefined, ar: boolean): string {
  if (code === 'PARENT_PHONE_SAME_AS_STUDENT')
    return ar
      ? 'لا يمكن أن يكون رقم هاتف ولي الأمر مطابقًا لرقم هاتف الطالب.'
      : 'Parent/guardian phone number cannot be the same as the student phone number.';
  if (code === 'NATIONAL_ID_TAKEN')
    return ar
      ? 'هذا الرقم القومي مسجّل بحساب آخر بالفعل.'
      : 'This national ID is already registered. A second account cannot use it.';
  if (code === 'PROFILE_CHANGED')
    return ar
      ? 'تغيّرت البيانات. أعد تحميل الصفحة قبل الحفظ؛ تعديلاتك لا تزال محفوظة.'
      : 'The details changed. Reload before saving; your edits are still in the form.';
  if (code === 'NATIONAL_ID_ADMIN_ONLY')
    return ar
      ? 'لتعديل الرقم القومي، تواصل مع فريق الدعم.'
      : 'Contact support to update your national ID.';
  if (code === 'PARENT_PHONE_ADMIN_ONLY')
    return ar
      ? 'لتعديل رقم هاتف ولي الأمر، تواصل مع فريق الدعم.'
      : 'Contact support to update your parent/guardian phone number.';
  if (code === 'DISPLAY_NAME_ADMIN_ONLY')
    return ar
      ? 'لتعديل الاسم، تواصل مع فريق الدعم.'
      : 'Contact support to update your name.';
  if (code === 'INVALID_SCHOOL_NAME')
    return ar
      ? 'يجب أن يحتوي اسم المدرسة على حروف وليس أرقامًا فقط.'
      : 'School name must contain letters, not just numbers.';
  if (code === 'STUDENT_DATA_UNCONFIGURED')
    return ar
      ? 'التسجيل متوقف مؤقتًا حاليًا. يرجى المحاولة لاحقًا.'
      : 'Registration is temporarily unavailable. Please try later.';
  return ar
    ? 'تعذّر الحفظ. راجع البيانات المطلوبة وحاول مرة أخرى.'
    : 'Could not save. Check the required details and retry.';
}

export function StudentDetailsFields({
  value,
  onChange,
  prefix,
  maskedId,
  lockedParentPhone,
  errorField,
  errorCode,
  admin = false,
  disabled = false,
}: {
  value: StudentDetails;
  onChange: (value: StudentDetails) => void;
  prefix: string;
  maskedId?: string | null;
  lockedParentPhone?: string | null;
  errorField?: string;
  errorCode?: string;
  admin?: boolean;
  disabled?: boolean;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string): string => (ar ? a : e);
  const set = (field: keyof StudentDetails, text: string): void =>
    onChange({ ...value, [field]: text });
  const error = (field: string): string | undefined =>
    errorField === field ? studentDataError(errorCode, ar) : undefined;

  return (
    <fieldset disabled={disabled} className="text-start" data-testid="student-details-fields">
      <legend className="mb-3 text-sm font-extrabold text-ink">
        <span className="inline-flex items-center gap-2">
          <IconUser size={16} className="text-primary-strong" />
          <span>{label('بيانات الطالب', 'Student details')}</span>
        </span>
      </legend>
      {maskedId ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-control border border-border bg-field px-3.5 py-3 text-sm">
          <IconShield size={16} className="mt-0.5 shrink-0 text-primary-strong" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink/70">
              {label('الرقم القومي المسجّل', 'Registered national ID')}
            </p>
            <p className="mt-0.5">
              <span dir="ltr" className="inline-block font-mono text-sm font-bold tabular-nums text-ink">
                {maskedId}
              </span>
            </p>
            {!admin ? (
              <p className="mt-1 text-xs text-muted">
                {label(
                  'لتعديل الرقم القومي، يرجى التواصل مع فريق الدعم.',
                  'Contact support to update your national ID.',
                )}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      {!admin && lockedParentPhone ? (
        <div
          className="mb-4 flex items-start gap-2.5 rounded-control border border-border bg-field px-3.5 py-3 text-sm"
          data-testid="student-parent-phone-locked"
        >
          <IconShield size={16} className="mt-0.5 shrink-0 text-primary-strong" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink/70">
              {label('رقم هاتف ولي الأمر المسجّل', 'Registered parent/guardian phone')}
            </p>
            <p className="mt-0.5">
              <span dir="ltr" className="inline-block font-mono text-sm font-bold tabular-nums text-ink">
                {lockedParentPhone}
              </span>
            </p>
            <p className="mt-1 text-xs text-muted">
              {label(
                'لتعديل رقم هاتف ولي الأمر، يرجى التواصل مع فريق الدعم.',
                'Contact support to update your parent/guardian phone number.',
              )}
            </p>
          </div>
        </div>
      ) : null}
      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        {!maskedId || admin ? (
          <Field
            id={`${prefix}-national-id`}
            label={
              admin && maskedId
                ? label(
                    'رقم قومي بديل (اتركه فارغًا للاحتفاظ بالحالي)',
                    'Replacement national ID (leave blank to keep current)',
                  )
                : label('الرقم القومي (اختياري)', 'National ID (optional)')
            }
            error={error('nationalId')}
          >
            <input
              id={`${prefix}-national-id`}
              name="nationalId"
              dir={value.nationalId ? 'ltr' : undefined}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              minLength={14}
              maxLength={14}
              pattern="[0-9٠-٩۰-۹]{14}"
              value={value.nationalId}
              placeholder={label('أدخل 14 رقمًا', '14 digits')}
              onChange={(e) => set('nationalId', e.target.value)}
              aria-invalid={errorField === 'nationalId'}
              aria-describedby={errorField === 'nationalId' ? `${prefix}-national-id-error` : undefined}
              className={textInputClassName(errorField === 'nationalId', `tabular-nums ${value.nationalId && ar ? 'text-end' : ''}`)}
            />
          </Field>
        ) : null}

        {admin || !lockedParentPhone ? (
          <Field
            id={`${prefix}-parent-phone`}
            label={
              admin
                ? label('رقم هاتف ولي الأمر', 'Parent/guardian phone')
                : label('رقم هاتف ولي الأمر *', 'Parent/guardian phone *')
            }
            error={error('parentPhone')}
          >
            <input
              id={`${prefix}-parent-phone`}
              name="parentPhone"
              type="tel"
              dir="ltr"
              placeholder="+20 1xxxxxxxxx"
              autoComplete="off"
              inputMode="tel"
              required={!admin}
              maxLength={25}
              value={value.parentPhone}
              onChange={(e) => set('parentPhone', e.target.value)}
              aria-invalid={errorField === 'parentPhone'}
              aria-describedby={errorField === 'parentPhone' ? `${prefix}-parent-phone-error` : undefined}
              className={textInputClassName(errorField === 'parentPhone', `tabular-nums ${ar ? 'text-end' : ''}`)}
            />
          </Field>
        ) : null}

        {(['schoolYear', 'governorate'] as const).map((field) => (
          <Field
            key={field}
            id={`${prefix}-${field}`}
            label={
              field === 'schoolYear'
                ? admin
                  ? label('الصف الدراسي', 'Grade level')
                  : label('الصف الدراسي *', 'Grade level *')
                : admin
                  ? label('المحافظة', 'Governorate')
                  : label('المحافظة *', 'Governorate *')
            }
            error={error(field)}
          >
            <FayqSelect
              id={`${prefix}-${field}`}
              name={field}
              required={!admin}
              value={value[field]}
              onChange={(val) => set(field, val)}
              invalid={errorField === field}
              options={[
                { value: '', label: label('يرجى الاختيار', 'Select…') },
                ...(field === 'schoolYear' ? years : governorates).map(([key, a, e]) => ({
                  value: key,
                  label: ar ? a : e,
                })),
              ]}
            />
          </Field>
        ))}

        <Field
          id={`${prefix}-school-name`}
          label={label('اسم المدرسة (اختياري)', 'School name (optional)')}
          error={error('schoolName')}
          className="sm:col-span-2"
        >
          <input
            id={`${prefix}-school-name`}
            name="schoolName"
            dir="auto"
            autoComplete="off"
            maxLength={150}
            placeholder={label('مثال: مدرسة المتفوقين الثانوية', 'e.g. Cairo Secondary School')}
            value={value.schoolName}
            onChange={(e) => set('schoolName', e.target.value)}
            aria-invalid={errorField === 'schoolName'}
            aria-describedby={errorField === 'schoolName' ? `${prefix}-school-name-error` : undefined}
            className={textInputClassName(errorField === 'schoolName')}
          />
        </Field>
      </div>
    </fieldset>
  );
}
