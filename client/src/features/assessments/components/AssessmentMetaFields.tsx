import { textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import type { Content } from './types';

interface AssessmentMetaFieldsProps {
  content: Content;
  kind: string;
  required: string;
  requirementGroup: string;
  label: (a: string, e: string) => string;
  onContentChange: (next: Content) => void;
  onKindChange: (value: string) => void;
  onRequiredChange: (value: string) => void;
}

export function AssessmentMetaFields({
  content,
  kind,
  required,
  requirementGroup,
  label,
  onContentChange,
  onKindChange,
  onRequiredChange,
}: AssessmentMetaFieldsProps): JSX.Element {
  return (
    <div className="grid gap-3.5 rounded-2xl border border-border bg-surface p-4 md:grid-cols-2">
      <label className="block text-start">
        <span className="text-sm font-semibold text-ink">العنوان بالعربية</span>
        <input
          required
          maxLength={200}
          dir="rtl"
          className={`${textInputClassName(false)} mt-1.5`}
          value={content.titleAr}
          onChange={(e) => onContentChange({ ...content, titleAr: e.target.value })}
        />
      </label>
      <label className="block text-start">
        <span className="text-sm font-semibold text-ink">Title in English</span>
        <input
          required
          maxLength={200}
          dir="ltr"
          className={`${textInputClassName(false)} mt-1.5`}
          value={content.titleEn}
          onChange={(e) => onContentChange({ ...content, titleEn: e.target.value })}
        />
      </label>
      <label className="block text-start">
        <span className="text-sm font-semibold text-ink">
          {label('التعليمات بالعربية', 'Arabic instructions')}
        </span>
        <textarea
          required
          maxLength={16000}
          dir="rtl"
          className={`${textInputClassName(false)} mt-1.5`}
          value={content.instructionsAr}
          onChange={(e) => onContentChange({ ...content, instructionsAr: e.target.value })}
        />
      </label>
      <label className="block text-start">
        <span className="text-sm font-semibold text-ink">English instructions</span>
        <textarea
          required
          maxLength={16000}
          dir="ltr"
          className={`${textInputClassName(false)} mt-1.5`}
          value={content.instructionsEn}
          onChange={(e) => onContentChange({ ...content, instructionsEn: e.target.value })}
        />
      </label>
      <label className="block text-start">
        <span className="text-sm font-semibold text-ink">
          {label('نوع التقييم', 'Assessment type')}
        </span>
        <FayqSelect
          className="mt-1.5"
          value={kind}
          onChange={onKindChange}
          options={[
            { value: 'ASSIGNMENT', label: label('واجب', 'Assignment') },
            { value: 'QUIZ', label: label('اختبار', 'Quiz') },
          ]}
        />
      </label>
      <fieldset data-testid="assessment-requirement" className="min-w-0 space-y-2">
        <legend className="text-sm font-semibold text-ink">
          {label('هل التقييم ده مطلوب لفتح الدرس اللي بعده؟', 'Required to continue?')}
        </legend>
        {[
          [
            'true',
            'مطلوب',
            'Required',
            'لازم الطالب ينجح فيه عشان يفتح الدرس اللي بعده.',
            'Must be passed to unlock the next lesson.',
          ],
          [
            'false',
            'اختياري',
            'Optional',
            'الطالب يقدر يكمّل باقي الدروس من غير ما يجتازه.',
            'Students can continue without passing it.',
          ],
        ].map(([value, titleAr, titleEn, helpAr, helpEn]) => (
          <label
            key={value}
            className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-control border p-3 transition-colors ${
              required === value
                ? 'border-admin bg-admin-selected'
                : 'border-border bg-field/60 hover:border-admin-border'
            }`}
          >
            <input
              type="radio"
              required
              name={`assessment-required-${requirementGroup}`}
              value={value}
              checked={required === value}
              onChange={() => onRequiredChange(value!)}
              data-testid={`assessment-required-${value}`}
              data-missing-message={label(
                'اختار «مطلوب» أو «اختياري» الأول قبل ما تحفظ التقييم.',
                'Choose Required or Optional before saving the assessment.',
              )}
              className="mt-1"
            />
            <span>
              <strong className="text-ink">{label(titleAr!, titleEn!)}</strong>
              <span className="block text-sm text-muted">
                {label(helpAr!, helpEn!)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
