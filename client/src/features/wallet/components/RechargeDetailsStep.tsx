import { Field, textInputClassName } from '../../../components/ui/Field';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { useLang } from '../../../i18n';
import { QUICK_AMOUNTS_EGP, type RechargeFieldKey } from './rechargeHelpers';

interface RechargeDetailsStepProps {
  amount: string;
  transferDate: string;
  reference: string;
  senderName: string;
  senderPhone: string;
  fieldErrors: Partial<Record<RechargeFieldKey, string>>;
  onAmountChange: (value: string) => void;
  onTransferDateChange: (value: string) => void;
  onReferenceChange: (value: string) => void;
  onSenderNameChange: (value: string) => void;
  onSenderPhoneChange: (value: string) => void;
}

export function RechargeDetailsStep({
  amount,
  transferDate,
  reference,
  senderName,
  senderPhone,
  fieldErrors,
  onAmountChange,
  onTransferDateChange,
  onReferenceChange,
  onSenderNameChange,
  onSenderPhoneChange,
}: RechargeDetailsStepProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  return (
    <section className="space-y-4 border-t border-border pt-6">
      <h2 className="flex items-center gap-2.5 text-base font-extrabold text-ink">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
          2
        </span>
        <span>{ar ? 'المبلغ وبيانات التحويل' : 'Amount & transfer details'}</span>
      </h2>

      <Field
        id="rch-amount"
        label={t.fieldAmount}
        error={fieldErrors.amount}
        shake={Boolean(fieldErrors.amount)}
        className="!mb-0"
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
          <div className="flex items-stretch overflow-hidden rounded-control border border-border-strong bg-field focus-within:border-primary-strong focus-within:ring-2 focus-within:ring-primary/25 sm:w-52 sm:shrink-0">
            <input
              id="rch-amount"
              name="amount"
              inputMode="decimal"
              required
              aria-invalid={fieldErrors.amount ? true : undefined}
              aria-describedby={fieldErrors.amount ? 'rch-amount-error' : undefined}
              value={amount}
              onChange={(e) => onAmountChange(e.target.value)}
              placeholder="300"
              dir="ltr"
              className="min-h-[48px] min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-base font-extrabold tabular-nums text-ink outline-none placeholder:font-normal placeholder:text-muted/60"
            />
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center whitespace-nowrap border-s border-border bg-elevated px-3.5 text-sm font-bold text-ink/80"
            >
              {ar ? 'ج.م' : 'EGP'}
            </span>
          </div>
          <div
            className="grid flex-1 grid-cols-4 gap-2"
            role="group"
            aria-label={ar ? 'مبالغ سريعة بالجنيه المصري' : 'Quick EGP amounts'}
          >
            {QUICK_AMOUNTS_EGP.map((preset) => {
              const active = amount.trim() === String(preset);
              return (
                <button
                  key={preset}
                  type="button"
                  data-testid={`recharge-quick-amount-${preset}`}
                  aria-pressed={active}
                  onClick={() => onAmountChange(String(preset))}
                  className={`min-h-[44px] cursor-pointer rounded-control border px-2 py-2 text-xs font-bold tabular-nums transition-colors ${
                    active
                      ? 'border-primary-strong bg-selected text-primary-strong'
                      : 'border-border bg-surface text-muted hover:border-border-strong hover:text-ink'
                  }`}
                >
                  {ar ? `${preset} ج.م` : `EGP ${preset}`}
                </button>
              );
            })}
          </div>
        </div>
      </Field>

      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        <Field
          id="rch-date"
          label={t.fieldTransferDate}
          error={fieldErrors.transferDate}
          shake={Boolean(fieldErrors.transferDate)}
        >
          <FayqDatePicker
            id="rch-date"
            name="transferDate"
            required
            invalid={Boolean(fieldErrors.transferDate)}
            value={transferDate}
            onChange={onTransferDateChange}
          />
        </Field>

        <Field
          id="rch-reference"
          label={ar ? 'رقم العملية / المرجع (اختياري)' : 'Transfer reference (optional)'}
          hint={
            ar
              ? 'يمكن تركه فارغًا إن لم يكن واضحًا في الإيصال؛ صورة الإيصال كافية.'
              : 'Leave blank if not easy to type — your receipt photo is enough.'
          }
        >
          <input
            id="rch-reference"
            name="reference"
            dir="ltr"
            placeholder="IPN-90421"
            value={reference}
            onChange={(e) => onReferenceChange(e.target.value)}
            className={textInputClassName(false, `font-mono ${ar ? 'text-end' : ''}`)}
          />
        </Field>

        <Field
          id="rch-sender"
          label={`${t.fieldSenderName} *`}
          error={fieldErrors.senderName}
          shake={Boolean(fieldErrors.senderName)}
        >
          <input
            id="rch-sender"
            name="senderName"
            required
            aria-invalid={fieldErrors.senderName ? true : undefined}
            aria-describedby={fieldErrors.senderName ? 'rch-sender-error' : undefined}
            placeholder={ar ? 'مثال: يوسف حسن محمود' : 'e.g. Youssef Hassan'}
            value={senderName}
            onChange={(e) => onSenderNameChange(e.target.value)}
            className={textInputClassName(Boolean(fieldErrors.senderName))}
          />
        </Field>

        <Field
          id="rch-phone"
          label={`${t.fieldSenderPhone} *`}
          error={fieldErrors.senderPhone}
          shake={Boolean(fieldErrors.senderPhone)}
        >
          <input
            id="rch-phone"
            name="senderPhone"
            type="tel"
            required
            dir="ltr"
            aria-invalid={fieldErrors.senderPhone ? true : undefined}
            aria-describedby={fieldErrors.senderPhone ? 'rch-phone-error' : undefined}
            placeholder="+20 1xxxxxxxxx"
            value={senderPhone}
            onChange={(e) => onSenderPhoneChange(e.target.value)}
            className={textInputClassName(
              Boolean(fieldErrors.senderPhone),
              `tabular-nums ${ar ? 'text-end' : ''}`,
            )}
          />
        </Field>
      </div>
    </section>
  );
}
