import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { IconPlus, IconTrash } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { textInputClassName } from '../../../components/ui/Field';
import type { IDEMode } from '../../ide/types';
import { TypedValueEditor } from '../TypedValueEditor';
import type { Check } from './types';

export function CheckBuilder({
  checks,
  onChange,
  mode,
}: {
  mode: IDEMode;
  checks: Check[];
  onChange: (c: Check[]) => void;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string): string => (ar ? a : e);
  const update = (i: number, c: Check): void =>
    onChange(checks.map((old, index) => (index === i ? c : old)));
  const show = (v: unknown): string =>
    typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v);

  return (
    <div data-admin-checks className="space-y-3 rounded-xl border border-border bg-field/40 p-3.5">
      <h4 className="font-bold text-ink">
        {label('اختبارات السلوك الخاصة', 'Private behavior checks')}
      </h4>
      <p className="text-sm text-muted">
        {label(
          'حدّد المخرجات المتوقعة أو ناتج الدالة أو سلوك الصفحة؛ ما تقارنش نص الكود نفسه.',
          'Define printed output, function results or web behavior. Never compare source text.',
        )}
      </p>
      {checks.map((c, i) => (
        <div
          key={i}
          data-admin-check
          className="space-y-3 rounded-control border border-border bg-surface p-3.5"
        >
          <label className="block text-start">
            <span className="text-sm font-semibold text-ink">{label('نوع الاختبار', 'Check type')}</span>
            <select
              value={c.type}
              className={`${textInputClassName(false)} mt-1.5`}
              onChange={(e) =>
                update(i, {
                  type: e.target.value,
                  ...(c.steps ? { steps: c.steps } : {}),
                  ...(!['console', 'function'].includes(e.target.value)
                    ? { selector: c.selector ?? '' }
                    : {}),
                  ...(['attribute', 'style', 'function'].includes(e.target.value)
                    ? { name: c.name ?? '' }
                    : {}),
                  ...(e.target.value === 'function' ? { args: c.args ?? [] } : {}),
                  ...(e.target.value !== 'exists' ? { expected: c.expected ?? '' } : {}),
                })
              }
            >
              {[
                ...(mode === 'web'
                  ? [
                      ['exists', 'وجود عنصر', 'Element exists'],
                      ['text', 'نص العنصر', 'Element text'],
                      ['value', 'قيمة العنصر', 'Element value'],
                      ['attribute', 'خاصية العنصر', 'Element attribute'],
                      ['style', 'تنسيق العنصر', 'Computed style'],
                    ]
                  : !['console', 'function'].includes(c.type)
                    ? [[c.type, 'اختبار صفحة سابق', 'Existing page check']]
                    : []),
                ['console', 'مخرجات console.log', 'Printed output (console.log)'],
                ['function', 'القيمة الراجعة من الدالة', 'Function return value'],
              ].map(([v, a, e]) => (
                <option key={v} value={v}>
                  {label(a, e)}
                </option>
              ))}
            </select>
          </label>
          {!['console', 'function'].includes(c.type) ? (
            <label className="block text-start">
              <span className="text-sm font-semibold text-ink">
                {label('محدّد العنصر (زي #result)', 'Element selector (e.g. #result)')}
              </span>
              <input
                required
                maxLength={256}
                dir="ltr"
                className={`${textInputClassName(false)} mt-1.5 font-mono`}
                value={c.selector ?? ''}
                onChange={(e) => update(i, { ...c, selector: e.target.value })}
              />
            </label>
          ) : null}
          {['attribute', 'style', 'function'].includes(c.type) ? (
            <label className="block text-start">
              <span className="text-sm font-semibold text-ink">
                {label('اسم الخاصية أو الدالة', 'Property or function name')}
              </span>
              <input
                required
                maxLength={100}
                pattern={
                  c.type === 'function'
                    ? '[A-Za-z_$][A-Za-z0-9_$]*'
                    : '[A-Za-z_$][A-Za-z0-9_$\\-]*'
                }
                dir="ltr"
                className={`${textInputClassName(false)} mt-1.5 font-mono`}
                value={c.name ?? ''}
                onChange={(e) => update(i, { ...c, name: e.target.value })}
              />
            </label>
          ) : null}
          {c.type === 'function' ? (
            <>
              <p className="text-sm text-muted">
                {label(
                  'مثال: الدالة sum والمدخلات 2 و3 والناتج المتوقع رقم 5. اكتب كل قيمة لوحدها؛ ما تكتبش اسم الدالة أو الأقواس جوه المدخلات.',
                  'Example: function sum, two inputs 2 and 3, expected Number 5. Each input is a separate value; do not enter the function name or parentheses as an input.',
                )}
              </p>
              <div className="space-y-3">
                <h5 className="font-semibold text-ink">
                  {label('مدخلات الدالة', 'Function inputs')}
                </h5>
                {(c.args ?? []).map((argument, index) => (
                  <div key={index} className="space-y-2 rounded-control border border-border bg-field/40 p-3">
                    <TypedValueEditor
                      name={label(`المدخل ${index + 1}`, `Input ${index + 1}`)}
                      value={argument}
                      onChange={(next) =>
                        update(i, {
                          ...c,
                          args: c.args!.map((old, at) => (at === index ? next : old)),
                        })
                      }
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        update(i, {
                          ...c,
                          args: c.args!.filter((_, at) => at !== index),
                        })
                      }
                    >
                      <IconTrash size={14} />
                      <span>{label('حذف المدخل', 'Remove input')}</span>
                    </Button>
                  </div>
                ))}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={(c.args?.length ?? 0) >= 10}
                  disabledReason={{
                    ar: 'الحد الأقصى ١٠ مدخلات للدالة.',
                    en: 'Maximum: 10 function inputs.',
                  }}
                  onClick={() => update(i, { ...c, args: [...(c.args ?? []), ''] })}
                >
                  <IconPlus size={14} />
                  <span>{label('إضافة مدخل', 'Add input')}</span>
                </Button>
              </div>
            </>
          ) : null}
          {['console', 'function'].includes(c.type) ? (
            <TypedValueEditor
              name={label('القيمة المتوقعة', 'Expected value')}
              value={c.expected ?? (c.expected === null ? null : '')}
              consoleOutput={c.type === 'console'}
              onChange={(expected) => update(i, { ...c, expected })}
            />
          ) : c.type !== 'exists' ? (
            <label className="block text-start">
              <span className="text-sm font-semibold text-ink">
                {label('الناتج المتوقع (زي ما بيظهر للطالب)', 'Expected output (as printed or displayed)')}
              </span>
              <input
                dir="ltr"
                className={`${textInputClassName(false)} mt-1.5`}
                value={show(c.expected)}
                onChange={(e) => update(i, { ...c, expected: e.target.value })}
              />
            </label>
          ) : null}
          {c.type === 'console' ? (
            <p className="text-sm text-muted">
              {label(
                'عشان console.log(2)، اختار «رقم» واكتب 2. وللنص، اختار «نص» واكتب Hello من غير علامات تنصيص. لو في أكتر من سطر طباعة، اختار «نص» واكتب كل سطر زي ما بيظهر بالظبط.',
                'For console.log(2), choose Number and enter 2. For text, choose Text and enter Hello without quotes. For several logs, choose Text and enter each output line exactly as displayed.',
              )}
            </p>
          ) : null}
          {c.type === 'console' &&
          typeof c.expected === 'string' &&
          /^".*"$/.test(c.expected) ? (
            <Notice kind="info">
              {label(
                'علامات التنصيص هنا بتتحسب جزء من الناتج المتوقع. لو عايز يطبع 2، امسح علامات التنصيص.',
                'Quotation marks in this field are part of the expected output. To print 2, remove those quotation marks.',
              )}
            </Notice>
          ) : null}
          {mode !== 'web' &&
          (!['console', 'function'].includes(c.type) || (c.steps?.length ?? 0) > 0) ? (
            <Notice kind="info">
              {label(
                'الاختبار ده فيه قواعد صفحة قديمة. المتاح حاليًا JavaScript بس؛ امسح التفاعلات وحوّل القواعد لمخرجات طباعة أو ناتج دالة وبعدين احفظ وانشر. القواعد القديمة مش بتتمسح تلقائي.',
                'This check contains earlier page rules. JavaScript is the current editor mode; remove interactions and use console or function checks, then save and publish. Existing rules are not removed automatically.',
              )}
            </Notice>
          ) : null}
          {(c.steps ?? []).map((s, j) => (
            <div
              key={j}
              data-testid="check-interaction"
              className="grid items-end gap-2 md:grid-cols-4"
            >
              <select
                aria-label={label('تفاعل قبل الاختبار', 'Interaction before check')}
                value={s.action}
                className={textInputClassName(false)}
                onChange={(e) =>
                  update(i, {
                    ...c,
                    steps: c.steps!.map((old, k) =>
                      k === j ? { ...old, action: e.target.value } : old,
                    ),
                  })
                }
              >
                <option value="click">{label('نقرة', 'Click')}</option>
                <option value="input">{label('إدخال', 'Input')}</option>
              </select>
              <input
                required
                maxLength={256}
                dir="ltr"
                aria-label={label('عنصر التفاعل', 'Interaction selector')}
                className={textInputClassName(false)}
                value={s.selector}
                onChange={(e) =>
                  update(i, {
                    ...c,
                    steps: c.steps!.map((old, k) =>
                      k === j ? { ...old, selector: e.target.value } : old,
                    ),
                  })
                }
              />
              {s.action === 'input' ? (
                <input
                  maxLength={2000}
                  aria-label={label('القيمة المدخلة', 'Input value')}
                  className={textInputClassName(false)}
                  value={s.value ?? ''}
                  onChange={(e) =>
                    update(i, {
                      ...c,
                      steps: c.steps!.map((old, k) =>
                        k === j ? { ...old, value: e.target.value } : old,
                      ),
                    })
                  }
                />
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                aria-label={label('حذف التفاعل', 'Remove interaction')}
                onClick={() =>
                  update(i, {
                    ...c,
                    steps: c.steps!.filter((_, index) => index !== j),
                  })
                }
              >
                <IconTrash size={14} />
                <span>{label('حذف التفاعل', 'Remove interaction')}</span>
              </Button>
            </div>
          ))}
          {mode === 'web' ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={(c.steps?.length ?? 0) >= 10}
              disabledReason={{
                ar: 'الحد الأقصى ١٠ تفاعلات لكل اختبار.',
                en: 'Maximum: 10 interactions per check.',
              }}
              onClick={() =>
                update(i, {
                  ...c,
                  steps: [...(c.steps ?? []), { action: 'click', selector: '' }],
                })
              }
            >
              <IconPlus size={14} />
              <span>{label('إضافة تفاعل', 'Add interaction')}</span>
            </Button>
          ) : null}
          <div className="flex flex-wrap gap-2 border-t border-border/60 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange(checks.filter((_, j) => j !== i))}
            >
              <IconTrash size={14} />
              <span>{label('حذف الاختبار', 'Remove check')}</span>
            </Button>
          </div>
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        disabled={checks.length >= 20}
        disabledReason={{
          ar: 'الحد الأقصى ٢٠ اختبار في التقييم الواحد.',
          en: 'Maximum: 20 checks per assessment.',
        }}
        data-admin-add-check
        onClick={() => onChange([...checks, { type: 'console', expected: '' }])}
      >
        <IconPlus size={15} />
        <span>{label('إضافة اختبار', 'Add check')}</span>
      </Button>
    </div>
  );
}
