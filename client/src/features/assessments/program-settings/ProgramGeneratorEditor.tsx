import { lazy, Suspense } from 'react';
import { textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import type { IDEMode } from '../../ide/types';

const WebIDE = lazy(() =>
  import('../../ide/WebIDE').then((m) => ({ default: m.WebIDE })),
);

export type ProgramGeneratorValue =
  | { mode: 'integer'; min: number; max: number; count: number }
  | { mode: 'custom'; code: string };

export function ProgramGeneratorEditor({
  generator,
  mode,
  onChange,
  label,
}: {
  generator: ProgramGeneratorValue;
  mode: IDEMode;
  onChange: (next: ProgramGeneratorValue) => void;
  label: (ar: string, en: string) => string;
}): JSX.Element {
  return (
    <>
      <label className="block">
        {label('توليد الاختبارات المخفية', 'Hidden input generator')}
        <FayqSelect
          testId="program-generator"
          value={generator.mode}
          onChange={(val) =>
            onChange(
              val === 'integer'
                ? { mode: 'integer', min: -10, max: 10, count: 10 }
                : {
                    mode: 'custom',
                    code:
                      mode === 'python'
                        ? 'import json\nprint(json.dumps(["2", "3", "-4"]))'
                        : 'console.log(JSON.stringify(["2", "3", "-4"]));',
                  },
            )
          }
          options={[
            {
              value: 'integer',
              label: label('أرقام صحيحة ضمن نطاق', 'Integers in a range'),
            },
            {
              value: 'custom',
              label: label('مولّد مدخلات مخصص', 'Custom input generator'),
            },
          ]}
        />
      </label>
      {generator.mode === 'integer' ? (
        <div className="grid gap-3 md:grid-cols-3">
          {(['min', 'max', 'count'] as const).map((key) => (
            <label key={key}>
              {label(
                key === 'min'
                  ? 'أقل قيمة'
                  : key === 'max'
                    ? 'أكبر قيمة'
                    : 'عدد المدخلات',
                key === 'min'
                  ? 'Minimum'
                  : key === 'max'
                    ? 'Maximum'
                    : 'Input count',
              )}
              <input
                data-testid={`generator-${key}`}
                required
                min={key === 'count' ? 1 : -1e9}
                max={key === 'count' ? 16 : 1e9}
                dir="ltr"
                type="number"
                step="1"
                aria-invalid={!Number.isSafeInteger(generator[key])}
                className={textInputClassName(false)}
                value={generator[key]}
                onChange={(e) =>
                  onChange({
                    ...generator,
                    [key]: e.target.value === '' ? NaN : Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
        </div>
      ) : (
        <>
          <p className="text-sm text-muted">
            {label(
              'اطبع JSON يحتوي على قائمة من نصوص المدخلات (حتى 16). يمكن إنشاء نصوص وأرقام متعددة وقوائم وكائنات. الكود ينفذ فقط داخل العزل.',
              'Print one JSON array of input strings (up to 16). You can generate strings, multiple numbers, arrays or objects. This code runs only in isolation.',
            )}
          </p>
          <div data-admin-required-code>
            <Suspense fallback={<p>…</p>}>
              <WebIDE
                mode={mode === 'python' ? 'python' : 'javascript'}
                value={{
                  html: '',
                  css: '',
                  javascript: mode === 'python' ? '' : generator.code,
                  python: mode === 'python' ? generator.code : '',
                }}
                onChange={(s) =>
                  onChange({
                    mode: 'custom',
                    code: mode === 'python' ? (s.python ?? '') : s.javascript,
                  })
                }
              />
            </Suspense>
          </div>
        </>
      )}
    </>
  );
}
