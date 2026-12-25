import { lazy, Suspense } from 'react';
import { useLang } from '../../i18n';
import { textInputClassName } from '../../components/ui/Field';
import { FayqSelect } from '../../components/ui/FayqSelect';
import type { IDEMode } from '../ide/types';
import {
  ProgramSamplesEditor,
  type ProgramSample,
} from './program-settings/ProgramSamplesEditor';
import {
  ProgramGeneratorEditor,
  type ProgramGeneratorValue,
} from './program-settings/ProgramGeneratorEditor';

export { PreparationPanel } from './program-settings/PreparationPanel';

const WebIDE = lazy(() =>
  import('../ide/WebIDE').then((m) => ({ default: m.WebIDE })),
);

export interface ProgramSettingsValue {
  inputAr: string;
  inputEn: string;
  outputAr: string;
  outputEn: string;
  comparison: 'tokens' | 'exact' | 'json';
  reference: string;
  samples: ProgramSample[];
  generator: ProgramGeneratorValue;
}

export const newProgram = (
  mode: IDEMode = 'javascript',
): ProgramSettingsValue => ({
  inputAr: 'رقم صحيح n.',
  inputEn: 'One integer n.',
  outputAr: 'اطبع مربع الرقم.',
  outputEn: 'Print the square of the number.',
  comparison: 'tokens',
  reference:
    mode === 'python'
      ? 'n = int(input())\nprint(n ** 2)'
      : 'const n = Number(readline());\nconsole.log(n ** 2);',
  samples: [{ input: '3', output: '9' }],
  generator: { mode: 'integer', min: -10, max: 10, count: 10 },
});

export function ProgramSettings({
  value,
  onChange,
  mode = 'javascript',
}: {
  mode?: IDEMode;
  value: ProgramSettingsValue;
  onChange: (v: ProgramSettingsValue) => void;
}): JSX.Element {
  const { lang } = useLang();
  const label = (ar: string, en: string): string => (lang === 'ar' ? ar : en);
  const field = (
    name: string,
    key: 'inputAr' | 'inputEn' | 'outputAr' | 'outputEn',
    dir: 'rtl' | 'ltr',
  ) => (
    <label>
      {name}
      <textarea
        required
        maxLength={2000}
        dir={dir}
        className={textInputClassName(false)}
        value={value[key]}
        onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <div data-testid="program-settings" className="space-y-4">
      {mode === 'python' ? (
        <p className="font-semibold">
          {label(
            'Python: اقرأ المدخلات باستخدام input() واطبع الناتج باستخدام print(). للكائنات استخدم json.dumps().',
            'Python: read with input() and print with print(). For JSON use json.dumps().',
          )}
        </p>
      ) : (
        <p className="text-sm text-muted">
          {label(
            'مسألة مدخلات ومخرجات: الطالب يقرأ السطور باستخدام readline() ويطبع الإجابة باستخدام console.log(). النموذج الحالي مثال للمربع؛ عدّل الوصف والحل والمدخلات لمسألتك.',
            'Input/output problem: students read lines using readline() and print with console.log(). The current template is a square example; adapt the instructions, solution and inputs to your problem.',
          )}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {field('تنسيق المدخلات بالعربية', 'inputAr', 'rtl')}
        {field('Input format in English', 'inputEn', 'ltr')}
        {field('تنسيق المخرجات بالعربية', 'outputAr', 'rtl')}
        {field('Output format in English', 'outputEn', 'ltr')}
      </div>
      <label className="block">
        {label('طريقة مقارنة الإجابة', 'Output comparison')}
        <FayqSelect
          testId="program-comparison"
          value={value.comparison}
          onChange={(val) =>
            onChange({
              ...value,
              comparison: val as ProgramSettingsValue['comparison'],
            })
          }
          options={[
            {
              value: 'tokens',
              label: label(
                'كلمات/أرقام (تجاهل فروق المسافات)',
                'Tokens (ignore whitespace differences)',
              ),
            },
            {
              value: 'exact',
              label: label(
                'نص مطابق (تجاهل المسافات في نهاية المخرجات)',
                'Exact text (ignore trailing whitespace)',
              ),
            },
            {
              value: 'json',
              label: label('قيمة JSON بنفس الأنواع', 'JSON value with matching types'),
            },
          ]}
        />
      </label>
      {value.comparison === 'json' && mode !== 'python' ? (
        <p className="text-sm text-muted">
          {label(
            'للكائنات والقوائم، استخدم console.log(JSON.stringify(value)) في الحل، وأدخل JSON صالحًا في مخرجات المثال.',
            'For objects and arrays, print console.log(JSON.stringify(value)) in the solution and enter valid JSON as the sample output.',
          )}
        </p>
      ) : null}
      <ProgramSamplesEditor
        samples={value.samples}
        onChange={(samples) => onChange({ ...value, samples })}
        label={label}
      />
      <details open data-admin-required-code>
        <summary className="font-semibold">
          {label(
            'الحل المرجعي الخاص (لا يشارك مع الطالب)',
            'Private reference solution (never shared)',
          )}
        </summary>
        <Suspense fallback={<p>…</p>}>
          <WebIDE
            mode={mode === 'python' ? 'python' : 'javascript'}
            value={{
              html: '',
              css: '',
              javascript: mode === 'python' ? '' : value.reference,
              python: mode === 'python' ? value.reference : '',
            }}
            defaultInput={value.samples[0]?.input ?? ''}
            onChange={(s) =>
              onChange({
                ...value,
                reference: mode === 'python' ? (s.python ?? '') : s.javascript,
              })
            }
          />
        </Suspense>
      </details>
      <ProgramGeneratorEditor
        generator={value.generator}
        mode={mode}
        onChange={(generator) => onChange({ ...value, generator })}
        label={label}
      />
      <p className="text-sm text-muted">
        {label(
          'احفظ ثم حضّر الاختبارات وراجعها قبل النشر. يجب أن يطابق الحل الأمثلة العامة ويعطي نتائج مستقرة. الحد 20 اختبارًا لكل تقييم؛ الحلول تعمل بالتزامن ولا تعتمد على مؤقتات أو شبكة.',
          'Save, prepare tests, then review before publishing. The reference must match public examples and give stable results. Limit: 20 tests per assessment. Programs run synchronously without timers or network access.',
        )}
      </p>
    </div>
  );
}
