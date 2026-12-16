import { useEffect, useRef, useState } from 'react';
import instaPayLogo from '../../../assets/payments/instapay.png';
import vodafoneLogo from '../../../assets/payments/vodafone.svg';
import { useLang } from '../../../i18n';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { AnimatedCheck } from '../../../components/ui/ErrorFeedback';
import { IconWallet } from '../../../components/ui/Icons';
import type { PaymentInstruction } from '../types/models';

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback for mobile WebViews.
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function PaymentDetails({
  receiving,
  stacked = false,
  compact = false,
}: {
  receiving: PaymentInstruction;
  stacked?: boolean;
  compact?: boolean;
}): JSX.Element {
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const [copied, setCopied] = useState('');
  const [copyError, setCopyError] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const label = (a: string, e: string): string => (ar ? a : e);
  const number = receiving.accountLabel;
  const trimmedNumber = number.trim();
  const isPhone = /^(\+20\d{10}|01\d{9})$/.test(trimmedNumber);
  const displayed = /^\+20\d{10}$/.test(trimmedNumber)
    ? `${trimmedNumber.slice(0, 3)} ${trimmedNumber.slice(3, 5)} ${trimmedNumber.slice(5, 9)} ${trimmedNumber.slice(9)}`
    : /^01\d{9}$/.test(trimmedNumber)
      ? `${trimmedNumber.slice(0, 4)} ${trimmedNumber.slice(4, 7)} ${trimmedNumber.slice(7)}`
      : number;
  const instructions = (ar ? receiving.instructionsAr : receiving.instructionsEn)
    .split(/(?<=\.)\s+|\n+/)
    .filter((s) => s.trim());

  useEffect(() => {
    setCopied('');
    setCopyError(false);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [number]);

  async function copy(): Promise<void> {
    setCopyError(false);
    const ok = await copyTextSafe(number);
    if (ok) {
      setCopied(number);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(''), 3000);
    } else {
      setCopyError(true);
    }
  }

  if (compact) {
    return (
      <div
        className="min-w-0 space-y-3 rounded-xl border border-border bg-elevated p-4"
        data-testid="payment-details"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-muted">
            {label('رقم الحساب أو عنوان التحويل', 'Receiving number or address')}
          </p>
          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-bold text-muted">
            {label('تحويل يدوي', 'Manual transfer')}
          </span>
        </div>

        <div className="flex flex-col gap-3 rounded-control border border-border-strong bg-surface p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p
            dir="ltr"
            className={`min-w-0 flex-1 select-all font-mono font-extrabold tabular-nums text-ink ${
              isPhone
                ? 'whitespace-nowrap text-center text-xl tracking-wider sm:text-start'
                : 'break-words text-start text-base sm:text-lg'
            }`}
            data-testid="receiving-number"
          >
            {displayed}
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void copy()}
            className="w-full sm:w-auto sm:shrink-0"
            data-testid="copy-receiving"
          >
            <span key={copied === number ? 'copied' : 'copy'} className="fayq-label-swap inline-flex items-center gap-2">
              {copied === number ? (
                <>
                  <AnimatedCheck size={15} />
                  <span>{label('تم النسخ', 'Copied')}</span>
                </>
              ) : (
                isPhone
                  ? label('نسخ الرقم', 'Copy number')
                  : label('نسخ بيانات التحويل', 'Copy receiving details')
              )}
            </span>
          </Button>
        </div>

        <p role="status" className="text-xs leading-relaxed text-muted">
          {copyError
            ? label(
                'تعذّر النسخ التلقائي. يمكنك تحديد الرقم ونسخه يدويًا.',
                'Could not copy automatically. Select and copy the number.',
              )
            : copied === number
              ? label(
                  'تم النسخ. تحقّق من اسم المستلم قبل إتمام التحويل.',
                  'Details copied; check the recipient name before transferring.',
                )
              : label(
                  'تحقّق من بيانات المستلم داخل تطبيق الدفع قبل تأكيد التحويل.',
                  'Check the recipient details in your payment app before transferring.',
                )}
        </p>

        {receiving.channel === 'INSTAPAY' &&
        receiving.qrUrl?.startsWith('/api/wallet/payment-settings/instapay/qr?') ? (
          <figure className="rounded-control border border-border bg-surface p-3.5">
            <img
              src={receiving.qrUrl}
              alt={label(
                'رمز QR لحساب إنستاباي؛ تحقّق من اسم المستلم داخل التطبيق',
                'InstaPay account QR; verify the recipient in the payment app',
              )}
              className="mx-auto h-auto max-h-52 max-w-full rounded-control bg-white object-contain p-2"
              data-testid="instapay-qr"
            />
            <figcaption className="mt-2.5 text-center text-xs leading-relaxed text-muted">
              {label(
                'امسح الرمز داخل إنستاباي وتحقّق من اسم المستلم والمبلغ قبل التحويل.',
                'Scan in InstaPay and verify the recipient and amount before transferring.',
              )}
            </figcaption>
          </figure>
        ) : null}

        {instructions.length > 0 ? (
          <div className="space-y-1.5 border-t border-border pt-3 text-xs leading-relaxed sm:text-sm">
            {instructions.map((text, index) => (
              <p key={index} className={index === 0 ? 'font-semibold text-ink' : 'text-muted'}>
                {text}
              </p>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <Card className="min-w-0 rounded-2xl !p-5 sm:!p-6" data-testid="payment-details">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          {receiving.channel === 'INSTAPAY' ? (
            <span className="flex h-10 w-28 shrink-0 items-center rounded-control bg-[#4b1673] px-3">
              <img
                src={instaPayLogo}
                alt=""
                width="1024"
                height="125"
                className="h-auto w-full"
                data-testid="payment-logo"
              />
            </span>
          ) : receiving.channel === 'MOBILE_WALLET' ? (
            <img
              src={vodafoneLogo}
              alt=""
              width="40"
              height="40"
              className="h-10 w-10 shrink-0"
              data-testid="payment-logo"
            />
          ) : (
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-border bg-elevated text-primary-strong">
              <IconWallet size={20} />
            </span>
          )}
          <h3 className="text-xl font-bold text-ink">
            {receiving.channel === 'INSTAPAY'
              ? t.channelInstapay
              : receiving.channel === 'BANK_TRANSFER'
                ? t.channelBank
                : t.channelMobile}
          </h3>
        </div>
        <span className="rounded-full border border-border bg-field px-3 py-1 text-xs font-bold text-muted sm:text-sm">
          {label('تحويل يدوي', 'Manual transfer')}
        </span>
      </div>
      <div className={`grid min-w-0 gap-5 ${stacked ? '' : 'md:grid-cols-2'}`}>
        <div className="min-w-0 rounded-control border border-border bg-elevated p-4">
          <p className="text-sm font-semibold text-muted">
            {label('رقم الحساب أو عنوان التحويل', 'Receiving number or address')}
          </p>
          <p
            dir="ltr"
            className={`my-3 select-all text-start font-mono text-xl font-bold tabular-nums text-ink sm:text-2xl ${
              isPhone ? 'whitespace-nowrap tracking-wider' : 'break-words'
            }`}
            data-testid="receiving-number"
          >
            {displayed}
          </p>
          <Button variant="secondary" onClick={() => void copy()} data-testid="copy-receiving">
            <span key={copied === number ? 'copied' : 'copy'} className="fayq-label-swap inline-flex items-center gap-2">
              {copied === number ? (
                <>
                  <AnimatedCheck size={16} />
                  <span>{label('تم النسخ', 'Copied')}</span>
                </>
              ) : (
                label('نسخ بيانات التحويل', 'Copy receiving details')
              )}
            </span>
          </Button>
          <p role="status" className="mt-2.5 text-sm text-muted">
            {copyError
              ? label(
                  'تعذّر النسخ التلقائي. يمكنك تحديد الرقم ونسخه يدويًا.',
                  'Could not copy automatically. Select and copy the number.',
                )
              : copied === number
                ? label(
                    'تم النسخ. تحقّق من اسم المستلم قبل إتمام التحويل.',
                    'Details copied; check the recipient name before transferring.',
                  )
                : label(
                    'تحقّق من بيانات المستلم داخل تطبيق الدفع قبل تأكيد التحويل.',
                    'Check the recipient details in your payment app.',
                  )}
          </p>
        </div>
        <div className="min-w-0">
          {receiving.channel === 'INSTAPAY' &&
          receiving.qrUrl?.startsWith('/api/wallet/payment-settings/instapay/qr?') ? (
            <figure className="mb-5 rounded-control border border-border bg-field p-4">
              <img
                src={receiving.qrUrl}
                alt={label(
                  'رمز QR لحساب إنستاباي؛ تحقّق من اسم المستلم داخل التطبيق',
                  'InstaPay account QR; verify the recipient in the payment app',
                )}
                className="mx-auto h-auto max-h-64 max-w-full rounded-control bg-white object-contain p-2"
                data-testid="instapay-qr"
              />
              <figcaption className="mt-3 text-sm leading-relaxed text-muted">
                {label(
                  'امسح الرمز داخل إنستاباي وتحقّق من اسم المستلم والمبلغ قبل التحويل. يُضاف الرصيد بعد مراجعة الإدارة.',
                  'Scan in InstaPay and verify the recipient and amount before transferring. Recharge still requires admin approval.',
                )}
              </figcaption>
            </figure>
          ) : null}
          <p className="mb-2 text-sm font-semibold text-muted">
            {label('المستلم وطريقة التحويل', 'Recipient and transfer instructions')}
          </p>
          <div className="space-y-3 text-base leading-7">
            {instructions.map((text, index) => (
              <p key={index} className={index === 0 ? 'font-semibold text-ink' : 'text-muted'}>
                {text}
              </p>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}
