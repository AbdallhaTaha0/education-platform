import { IconArrowEnd, IconChevronDown } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { localizeCode, useLang } from '../../../i18n';
import type { PaymentInstruction } from '../types/models';
import { PaymentDetails } from './PaymentDetails';

interface WalletPaymentMethodsProps {
  instructions: PaymentInstruction[] | null;
  instructionsError: string | null;
}

export function WalletPaymentMethods({
  instructions,
  instructionsError,
}: WalletPaymentMethodsProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  const rechargeSteps = [
    [
      '1',
      ar ? 'حوّل المبلغ' : 'Transfer funds',
      ar
        ? 'اختر إحدى طرق التحويل المتاحة أدناه وحوّل المبلغ المطلوب.'
        : 'Pick a configured transfer method below and send the amount.',
    ],
    [
      '2',
      ar ? 'أرفق صورة الإيصال' : 'Upload receipt proof',
      ar
        ? 'قدّم طلب الشحن وأدخل رقم العملية وأرفق صورة واضحة للإيصال.'
        : 'Submit the recharge form with the reference and receipt screenshot.',
    ],
    [
      '3',
      ar ? 'مراجعة وإضافة الرصيد' : 'Admin verifies & credits',
      ar
        ? 'تراجع الإدارة الإيصال وتضيف الرصيد إلى محفظتك، ثم يمكنك الاشتراك في الدورة التي تختارها.'
        : 'An admin verifies your receipt and credits your wallet so you can enroll.',
    ],
  ] as const;

  const methodsBody = (gridClass: string): JSX.Element => (
    <>
      {instructions?.length === 0 ? (
        <div className="mt-3">
          <Notice kind="info">
            {ar
              ? 'الشحن متوقف مؤقتًا حاليًا. يرجى التواصل مع فريق الدعم.'
              : 'Recharge is temporarily unavailable. Contact support.'}
          </Notice>
        </div>
      ) : null}
      {instructionsError !== null ? (
        <div className="mt-3">
          <Notice kind="error" inline>{localizeCode(t, instructionsError)}</Notice>
        </div>
      ) : null}
      {instructions !== null && instructions.length > 0 ? (
        <div className={`mt-3 grid gap-4 ${gridClass}`}>
          {instructions.map((channel) => (
            <PaymentDetails key={channel.channel} receiving={channel} stacked />
          ))}
        </div>
      ) : null}
    </>
  );

  return (
    <>
      <ol
        className="mt-6 grid gap-4 md:grid-cols-3"
        aria-label={ar ? 'خطوات شحن المحفظة' : 'How manual recharge works'}
      >
        {rechargeSteps.map(([num, title, desc], idx) => (
          <li
            key={num}
            className="flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-primary text-sm font-extrabold tabular-nums text-primary-ink"
              >
                {num}
              </span>
              {idx < rechargeSteps.length - 1 ? (
                <span
                  aria-hidden="true"
                  className="hidden items-center gap-1.5 text-muted md:inline-flex"
                >
                  <span className="h-px w-8 bg-border-strong" />
                  <IconArrowEnd size={15} />
                </span>
              ) : null}
            </div>
            <div>
              <p className="text-sm font-extrabold text-ink sm:text-base">{title}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">{desc}</p>
            </div>
          </li>
        ))}
      </ol>

      <section className="mt-8 hidden md:block" data-testid="wallet-payment-methods-desktop">
        <h2 className="section-title text-ink">{t.instructionsTitle}</h2>
        <div data-testid="payment-methods">{methodsBody('lg:grid-cols-2')}</div>
      </section>

      <details
        className="wallet-collapsible group mt-8 rounded-2xl border border-border bg-surface px-4 py-2 md:hidden"
        data-testid="wallet-payment-methods"
      >
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 text-base font-extrabold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
          <span>{ar ? 'طرق التحويل المتاحة' : 'Available transfer methods'}</span>
          <IconChevronDown
            size={18}
            className="shrink-0 text-muted transition-transform duration-150 ease-[var(--ease-out)] group-open:rotate-180"
          />
        </summary>
        <div className="wallet-collapsible__body pb-3">{methodsBody('')}</div>
      </details>
    </>
  );
}
