import { Field, textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import type { Lang } from '../../../i18n';
import { localizeTeachingMonth, type PackageFormState } from '../model';

interface PackageSlotsEditorProps {
  form: PackageFormState;
  lang: Lang;
  fieldError: string | null;
  errorDetail: string;
  slotOverrideOptions: (index: number) => Array<{ value: string; label: string }>;
  onUpdateSlot: (
    index: number,
    patch: Partial<{ teachingMonth: string; overrideCourseId: string }>,
  ) => void;
}

export function PackageSlotsEditor({
  form,
  lang,
  fieldError,
  errorDetail,
  slotOverrideOptions,
  onUpdateSlot,
}: PackageSlotsEditorProps): JSX.Element {
  const ar = lang === 'ar';

  return (
    <div className="rounded-xl border border-border bg-field/60 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-ink">
          {ar
            ? 'الأشهر الثلاثة (تُربط تلقائيًا عند النشر)'
            : 'Three teaching months (auto-linked on publish)'}
        </p>
        <span className="text-xs font-semibold text-muted">
          {ar ? 'التثبيت اليدوي اختياري تمامًا' : 'Manual course override is optional'}
        </span>
      </div>
      <div className="space-y-4">
        {[0, 1, 2].map((i) => {
          const slotInvalid = fieldError === 'slots' || fieldError === `slot-${i}`;
          const monthLabel = localizeTeachingMonth(form.slots[i]?.teachingMonth, lang);
          return (
            <div
              key={i}
              className="grid gap-3 rounded-lg border border-border/80 bg-surface p-3.5 md:grid-cols-[200px_1fr]"
            >
              <Field
                id={`pkg-slot-month-${i}`}
                label={`${ar ? 'الشهر' : 'Month'} ${i + 1}`}
                className="!mb-0"
              >
                <input
                  id={`pkg-slot-month-${i}`}
                  type="month"
                  dir="ltr"
                  required
                  aria-invalid={fieldError === 'slots' || undefined}
                  className={`${textInputClassName(fieldError === 'slots')} tabular-nums`}
                  value={form.slots[i]?.teachingMonth ?? ''}
                  onChange={(e) =>
                    onUpdateSlot(i, { teachingMonth: e.target.value, overrideCourseId: '' })
                  }
                />
                {monthLabel ? (
                  <p className="mt-1 text-xs font-medium text-muted">{monthLabel}</p>
                ) : null}
              </Field>
              <Field
                id={`pkg-slot-override-${i}`}
                label={
                  ar
                    ? 'ربط الكورس (اختياري — الافتراضي تلقائي)'
                    : 'Course override (optional — automatic by default)'
                }
                className="!mb-0"
              >
                <FayqSelect
                  id={`pkg-slot-override-${i}`}
                  invalid={slotInvalid}
                  value={form.slots[i]?.overrideCourseId ?? ''}
                  onChange={(val) => onUpdateSlot(i, { overrideCourseId: val })}
                  options={slotOverrideOptions(i)}
                />
                {fieldError === `slot-${i}` && errorDetail ? (
                  <p className="mt-1 text-xs font-semibold text-error-fg">{errorDetail}</p>
                ) : null}
              </Field>
            </div>
          );
        })}
      </div>
      {fieldError === 'slots' ? (
        <p id="pkg-slots-error" className="mt-2 text-sm font-semibold text-error-fg">
          {ar
            ? 'أدخل ٣ أشهر مختلفة بصيغة YYYY-MM (مثل 2026-10).'
            : 'Enter three distinct months in YYYY-MM format (e.g. 2026-10).'}
        </p>
      ) : null}
    </div>
  );
}
