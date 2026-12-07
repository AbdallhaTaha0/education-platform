import { useLang } from '../../i18n';
import { Field, textInputClassName } from '../../components/ui/Field';
import { FayqSelect } from '../../components/ui/FayqSelect';
import type { AccessMode } from './model';
export interface AccessDraft {
  mode: AccessMode;
  duration: string;
  deadline: string;
}
export function AccessFields({
  value,
  onChange,
  prefix,
}: {
  value: AccessDraft;
  onChange: (v: AccessDraft) => void;
  prefix: string;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field id={`${prefix}-mode`} label={ar ? 'مدة الاشتراك في الكورس' : 'Course access'}>
        <FayqSelect
          id={`${prefix}-mode`}
          value={value.mode}
          onChange={(v) => onChange({ ...value, mode: v as AccessMode })}
          options={[
            { value: 'DURATION', label: ar ? 'مدة بالأيام' : 'Duration from purchase' },
            { value: 'TERM_END', label: ar ? 'حتى نهاية الترم' : 'Until term end' },
            { value: 'YEAR_END', label: ar ? 'حتى نهاية السنة' : 'Until academic-year end' },
            {
              value: 'UNTIL_REMOVAL',
              label: ar ? 'مفتوح بدون انتهاء' : 'Until permanent removal, no expiry',
            },
          ]}
        />
      </Field>
      {value.mode === 'DURATION' ? (
        <Field id={`${prefix}-days`} label={ar ? 'المدة بالأيام' : 'Duration in days'}>
          <input
            id={`${prefix}-days`}
            type="number"
            min="1"
            max="3650"
            required
            className={textInputClassName(false)}
            value={value.duration}
            onChange={(e) => onChange({ ...value, duration: e.target.value })}
          />
        </Field>
      ) : value.mode === 'UNTIL_REMOVAL' ? (
        <p className="text-sm">
          {ar
            ? 'مفتوح بدون موعد انتهاء، لحد ما الإدارة تحذف الكورس نهائيًا.'
            : 'No expiry, until the admin permanently removes this course.'}
        </p>
      ) : (
        <Field
          id={`${prefix}-deadline`}
          label={ar ? 'موعد الانتهاء بتوقيت القاهرة' : 'End date and time — Cairo'}
        >
          <input
            id={`${prefix}-deadline`}
            type="datetime-local"
            step="1"
            required
            className={textInputClassName(false)}
            value={value.deadline}
            onChange={(e) => onChange({ ...value, deadline: e.target.value })}
          />
        </Field>
      )}
    </div>
  );
}
