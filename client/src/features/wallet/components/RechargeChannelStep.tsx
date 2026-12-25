import { useRef } from 'react';
import instaPayLogo from '../../../assets/payments/instapay.png';
import vodafoneLogo from '../../../assets/payments/vodafone.svg';
import { IconCheck, IconWallet } from '../../../components/ui/Icons';
import type { PaymentInstruction, RechargeChannel } from '../types/models';
import { PaymentDetails } from './PaymentDetails';

interface RechargeChannelStepProps {
  channelOptions: RechargeChannel[];
  channel: RechargeChannel | '';
  receiving: PaymentInstruction | undefined;
  ar: boolean;
  label: string;
  channelLabel: (c: RechargeChannel) => string;
  onSelect: (channel: RechargeChannel) => void;
}

export function RechargeChannelStep({
  channelOptions,
  channel,
  receiving,
  ar,
  label,
  channelLabel,
  onSelect,
}: RechargeChannelStepProps): JSX.Element {
  const channelRefs = useRef<Map<RechargeChannel, HTMLButtonElement>>(new Map());
  const channelGridClass =
    channelOptions.length >= 3
      ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-3'
      : channelOptions.length === 2
        ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2'
        : 'grid grid-cols-1 gap-2.5';

  return (
    <section className="space-y-4">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
          1
        </span>
        <div>
          <h2 className="text-base font-extrabold text-ink">
            {ar ? 'اختر طريقة التحويل وحوّل المبلغ' : 'Choose transfer method & send funds'}
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {ar
              ? 'اختر وسيلة التحويل المناسبة، ثم انسخ الرقم أو العنوان الظاهر أدناه.'
              : 'Pick how you will transfer and copy the receiving details below.'}
          </p>
        </div>
      </div>

      {channelOptions.length > 0 ? (
        <div
          className={channelGridClass}
          role="radiogroup"
          aria-label={label}
          id="rch-channel"
        >
          {channelOptions.map((c, idx) => {
            const selected = channel === c;
            const focusedIndex = Math.max(0, channelOptions.indexOf(channel as RechargeChannel));
            return (
              <button
                key={c}
                ref={(el) => {
                  if (el) channelRefs.current.set(c, el);
                  else channelRefs.current.delete(c);
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={idx === focusedIndex ? 0 : -1}
                data-testid={`recharge-channel-${c.toLowerCase()}`}
                onClick={() => onSelect(c)}
                onKeyDown={(e) => {
                  let nextIdx: number | null = null;
                  if (e.key === 'ArrowDown') {
                    nextIdx = (idx + 1) % channelOptions.length;
                  } else if (e.key === 'ArrowUp') {
                    nextIdx = (idx - 1 + channelOptions.length) % channelOptions.length;
                  } else if (e.key === 'ArrowRight') {
                    nextIdx = (idx + (ar ? -1 : 1) + channelOptions.length) % channelOptions.length;
                  } else if (e.key === 'ArrowLeft') {
                    nextIdx = (idx + (ar ? 1 : -1) + channelOptions.length) % channelOptions.length;
                  } else if (e.key === 'Home') {
                    nextIdx = 0;
                  } else if (e.key === 'End') {
                    nextIdx = channelOptions.length - 1;
                  }
                  if (nextIdx === null) return;
                  e.preventDefault();
                  const nextChannel = channelOptions[nextIdx];
                  if (!nextChannel) return;
                  onSelect(nextChannel);
                  channelRefs.current.get(nextChannel)?.focus();
                }}
                className={`flex min-h-[54px] cursor-pointer items-center gap-3 rounded-xl border-2 px-3.5 py-3 text-start transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  selected
                    ? 'border-primary-strong bg-selected text-ink'
                    : 'border-border bg-surface text-ink hover:border-border-strong'
                }`}
              >
                {c === 'INSTAPAY' ? (
                  <span className="flex h-8 w-24 shrink-0 items-center rounded-control bg-[#4b1673] px-2.5">
                    <img
                      src={instaPayLogo}
                      alt=""
                      width="1024"
                      height="125"
                      className="h-auto w-full"
                      data-testid="payment-logo"
                    />
                  </span>
                ) : c === 'MOBILE_WALLET' ? (
                  <img
                    src={vodafoneLogo}
                    alt=""
                    width="32"
                    height="32"
                    className="h-8 w-8 shrink-0"
                    data-testid="payment-logo"
                  />
                ) : (
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border bg-elevated text-primary-strong">
                    <IconWallet size={17} />
                  </span>
                )}
                <span className="min-w-0 flex-1 text-sm font-bold">{channelLabel(c)}</span>
                {selected ? (
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-ink">
                    <IconCheck size={12} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {receiving ? (
        <div data-testid="recharge-receiving">
          <PaymentDetails receiving={receiving} compact />
        </div>
      ) : null}
    </section>
  );
}
