import { Card } from '../../../components/ui/Card';
import { IconArrowEnd, IconCheck } from '../../../components/ui/Icons';
import type { Lang } from '../../../i18n';
import { formatEgp } from '../../catalog/types/models';
import type { PackageReceipt } from '../api';
import { PackageReceiptItems } from '../PackageReceiptItems';
import { displayDeadline } from '../model';

interface PackageReceiptCardProps {
  receipt: PackageReceipt;
  lang: Lang;
  priceLabel: string;
  validUntil: string;
}

export function PackageReceiptCard({
  receipt,
  lang,
  priceLabel,
  validUntil,
}: PackageReceiptCardProps): JSX.Element {
  const ar = lang === 'ar';

  return (
    <Card
      elevated
      className="mx-auto mt-6 max-w-2xl rounded-2xl border-border-strong bg-surface !p-6 text-start"
    >
      <p className="inline-flex items-center gap-1.5 rounded-full border border-success-fg/40 bg-success-bg px-3 py-1 text-xs font-extrabold text-success-fg">
        <IconCheck size={14} />
        <span>{ar ? 'تم الاشتراك بنجاح' : 'Purchase complete'}</span>
      </p>
      <h1 className="mt-3 text-2xl font-extrabold text-ink sm:text-3xl">
        {ar ? 'الباقة بقت في حسابك' : 'Your package is ready'}
      </h1>
      <p className="mt-2 text-base font-semibold text-ink">
        {ar ? receipt.titleAr : receipt.titleEn}
      </p>
      <div className="mt-4 flex flex-wrap gap-6 rounded-xl border border-border bg-field p-4 tabular-nums">
        <div>
          <span className="block text-xs text-muted">{priceLabel}</span>
          <strong className="text-lg font-extrabold tabular-nums text-ink">
            {formatEgp(receipt.pricePiastres, lang)}
          </strong>
        </div>
        <div>
          <span className="block text-xs text-muted">{validUntil}</span>
          <strong className="text-sm font-bold tabular-nums text-ink">
            {displayDeadline(receipt.endsAt, lang)} ({ar ? 'بتوقيت القاهرة' : 'Cairo'})
          </strong>
        </div>
      </div>
      <PackageReceiptItems items={receipt.items} endsAt={receipt.endsAt} lang={lang} />
      <a
        href="#/dashboard"
        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
      >
        <span>{ar ? 'افتح كورساتي' : 'Go to My learning'}</span>
        <IconArrowEnd size={18} />
      </a>
    </Card>
  );
}
