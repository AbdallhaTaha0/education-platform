import { useLang } from '../../i18n';
import { Field, textInputClassName } from '../../components/ui/Field';
import { FayqSelect } from '../../components/ui/FayqSelect';
import { emptyAcademic, type Academic } from './model';
export function AcademicFields({
  value,
  onChange,
}: {
  value: Academic | null;
  onChange: (v: Academic | null) => void;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const update = (patch: Partial<Academic>) => onChange({ ...(value ?? emptyAcademic), ...patch });
  return (
    <fieldset className="mt-5 rounded-card border border-border p-4">
      <legend className="px-2 font-bold">
        {ar ? 'تصنيف الكورس الدراسي' : 'Academic placement'}
      </legend>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={value !== null}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? {
                    ...emptyAcademic,
                    grade: 'FIRST_SECONDARY',
                    term: 1,
                    courseKind: 'MONTHLY_EXPLANATION',
                  }
                : null,
            )
          }
        />
        {ar ? 'تصنيف الكورس حسب الصف والسنة' : 'Classify by grade and academic year'}
      </label>
      {value !== null ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field id="academic-grade" label={ar ? 'الصف' : 'Grade'}>
            <FayqSelect
              id="academic-grade"
              value={value.grade ?? ''}
              onChange={(v) => update({ grade: v, term: value.term ?? 1 })}
              options={[
                { value: 'FIRST_SECONDARY', label: ar ? 'أولى ثانوي' : 'First secondary' },
                { value: 'SECOND_SECONDARY', label: ar ? 'تانية ثانوي' : 'Second secondary' },
              ]}
            />
          </Field>
          <Field
            id="academic-year"
            label={ar ? 'السنة الدراسية، مثال 2026/2027' : 'Academic year, e.g. 2026/2027'}
          >
            <input
              id="academic-year"
              dir="ltr"
              required
              className={textInputClassName(false)}
              placeholder="2026/2027"
              value={value.academicYear ?? ''}
              onChange={(e) => update({ academicYear: e.target.value })}
            />
          </Field>
          <Field id="academic-term" label={ar ? 'الترم' : 'Term'}>
            <FayqSelect
              id="academic-term"
              required
              value={value.term != null ? String(value.term) : ''}
              placeholder={ar ? 'اختر الترم' : 'Choose a term'}
              onChange={(v) => update({ term: Number(v) })}
              options={[
                { value: '1', label: ar ? 'الترم الأول' : 'Term 1' },
                { value: '2', label: ar ? 'الترم الثاني' : 'Term 2' },
              ]}
            />
          </Field>
          <Field id="academic-kind" label={ar ? 'نوع الكورس' : 'Course type'}>
            <FayqSelect
              id="academic-kind"
              value={value.courseKind ?? ''}
              onChange={(v) =>
                update({
                  courseKind: v,
                  teachingMonth: v === 'REVISION' ? null : value.teachingMonth,
                })
              }
              options={[
                { value: 'MONTHLY_EXPLANATION', label: ar ? 'شرح شهري' : 'Monthly explanation' },
                { value: 'REVISION', label: ar ? 'مراجعة' : 'Revision' },
              ]}
            />
          </Field>
          {value.courseKind === 'MONTHLY_EXPLANATION' ? (
            <Field id="academic-month" label={ar ? 'شهر الشرح' : 'Teaching month'}>
              <input
                id="academic-month"
                type="month"
                required
                className={textInputClassName(false)}
                value={value.teachingMonth ?? ''}
                onChange={(e) => update({ teachingMonth: e.target.value })}
              />
            </Field>
          ) : null}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">
          {ar
            ? 'الكورسات القديمة بتفضل من غير تصنيف لحد ما الإدارة تحدده.'
            : 'Existing courses stay unclassified until an admin assigns placement.'}
        </p>
      )}
    </fieldset>
  );
}
