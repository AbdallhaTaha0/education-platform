import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';

export interface ProgramSample {
  input: string;
  output: string;
}

export function ProgramSamplesEditor({
  samples,
  onChange,
  label,
}: {
  samples: ProgramSample[];
  onChange: (next: ProgramSample[]) => void;
  label: (ar: string, en: string) => string;
}): JSX.Element {
  return (
    <>
      <h4 className="font-semibold">
        {label('أمثلة عامة للطالب', 'Public examples')}
      </h4>
      {samples.map((sample, i) => (
        <div
          key={i}
          data-testid="program-sample"
          className="grid gap-3 rounded-control border border-border p-3 md:grid-cols-2"
        >
          <label>
            {label('مدخل المثال', 'Sample input')}
            <textarea
              dir="ltr"
              maxLength={8192}
              className={textInputClassName(false)}
              value={sample.input}
              onChange={(e) =>
                onChange(
                  samples.map((s, at) =>
                    at === i ? { ...s, input: e.target.value } : s,
                  ),
                )
              }
            />
          </label>
          <label>
            {label('الإجابة الصحيحة للمثال', 'Sample output')}
            <textarea
              dir="ltr"
              maxLength={8192}
              className={textInputClassName(false)}
              value={sample.output}
              onChange={(e) =>
                onChange(
                  samples.map((s, at) =>
                    at === i ? { ...s, output: e.target.value } : s,
                  ),
                )
              }
            />
          </label>
          <Button
            variant="secondary"
            disabled={samples.length === 1}
            disabledReason={{
              ar: 'يجب الاحتفاظ بمثال واحد على الأقل.',
              en: 'Keep at least one example.',
            }}
            onClick={() => onChange(samples.filter((_, at) => at !== i))}
          >
            {label('حذف المثال', 'Remove example')}
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        disabled={samples.length >= 3}
        disabledReason={{
          ar: 'الحد الأقصى ٣ أمثلة. عدّل مثالًا أو احذفه لإضافة آخر.',
          en: 'Maximum: 3 examples. Edit or remove one to add another.',
        }}
        onClick={() => onChange([...samples, { input: '', output: '' }])}
      >
        {label('إضافة مثال', 'Add example')}
      </Button>
    </>
  );
}
