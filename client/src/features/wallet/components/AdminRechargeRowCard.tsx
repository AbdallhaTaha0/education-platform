import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { IconClock, IconReceipt } from '../../../components/ui/Icons';
import { Money } from './Money';
import { RequestStatus } from './RequestStatus';
import type { AdminRechargeRow } from '../types/models';

interface AdminRechargeRowCardProps {
  row: AdminRechargeRow;
  isNew: boolean;
  copiedPhone: boolean;
  ar: boolean;
  channelBadgeLabel: (ch: AdminRechargeRow['channel']) => string;
  onCopyPhone: (rowId: string, phone: string) => void;
  onOpen: (row: AdminRechargeRow) => void;
}

export function AdminRechargeRowCard({
  row,
  isNew,
  copiedPhone,
  ar,
  channelBadgeLabel,
  onCopyPhone,
  onOpen,
}: AdminRechargeRowCardProps): JSX.Element {
  const ageHours =
    row.status === 'PENDING' ? (Date.now() - new Date(row.createdAt).getTime()) / 3_600_000 : 0;

  return (
    <li>
      <Card className="flex flex-col gap-3 rounded-2xl border-border bg-surface !p-4 transition-colors hover:border-admin-border sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="whitespace-nowrap text-lg font-extrabold tabular-nums text-ink">
              <Money piastres={row.amountPiastres} />
            </span>
            {isNew ? (
              <span
                data-testid={`admin-recharge-new-${row.id}`}
                className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold text-primary-ink"
              >
                {ar ? 'جديد' : 'New'}
              </span>
            ) : null}
            <span className="inline-flex whitespace-nowrap rounded-full border border-admin-border/70 bg-admin-selected px-2.5 py-0.5 text-xs font-bold text-admin">
              {channelBadgeLabel(row.channel)}
            </span>
            <span className="w-full text-sm font-bold text-ink sm:w-auto">
              {row.senderName}
            </span>
          </div>
          <div className="grid gap-1.5 text-xs tabular-nums text-ink/85 sm:grid-cols-2 sm:gap-x-4">
            {row.senderPhone ? (
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-muted">{ar ? 'الهاتف:' : 'Phone:'}</span>
                <button
                  type="button"
                  data-testid={`admin-copy-phone-${row.id}`}
                  onClick={() => onCopyPhone(row.id, row.senderPhone ?? '')}
                  className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-border bg-field px-2.5 py-0.5 font-mono text-xs font-semibold text-ink/90 transition-colors hover:border-admin-border hover:text-ink"
                  title={ar ? 'انسخ رقم المحوِّل' : 'Copy sender phone'}
                  dir="ltr"
                >
                  <span>{row.senderPhone}</span>
                  <span className="font-sans text-[11px] font-bold text-admin">
                    {copiedPhone
                      ? ar ? '✓ تم النسخ' : '✓ Copied'
                      : ar ? 'نسخ' : 'Copy'}
                  </span>
                </button>
              </div>
            ) : null}
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-muted">{ar ? 'المرجع:' : 'Reference:'}</span>
              <span className="font-mono font-semibold text-ink/90" dir="ltr">
                {row.referenceNorm}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-muted">{ar ? 'التاريخ:' : 'Date:'}</span>
              <span className="inline-flex items-center gap-1">
                <IconClock size={12} />
                <span>
                  {new Date(row.transferDate).toLocaleDateString(
                    ar ? 'ar-EG-u-nu-latn' : 'en-GB',
                    { timeZone: 'Africa/Cairo' },
                  )}
                </span>
              </span>
            </div>
            {row.proofFilename ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 font-semibold text-muted">
                  {ar ? 'الإيصال:' : 'Receipt:'}
                </span>
                <span className="min-w-0 truncate">{row.proofFilename}</span>
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
          <div className="flex flex-wrap items-center gap-2">
            <RequestStatus status={row.status} />
            {row.status === 'PENDING' && ageHours >= 2 ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  ageHours >= 6 ? 'bg-rejected-bg text-rejected-fg' : 'bg-pending-bg text-pending-fg'
                }`}
              >
                <IconClock size={11} />
                {ar ? `معلّق منذ ${Math.floor(ageHours)} س` : `Pending ${Math.floor(ageHours)}h`}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="#/admin/students"
              className="inline-flex min-h-[36px] items-center rounded-control border border-border bg-field px-2.5 text-xs font-bold text-ink no-underline transition-colors hover:border-admin-border hover:text-admin"
            >
              {ar ? 'حساب الطالب ↗' : 'Student ↗'}
            </a>
            <Button
              variant={row.status === 'PENDING' ? 'admin' : 'secondary'}
              size="sm"
              onClick={() => onOpen(row)}
            >
              <IconReceipt size={15} />
              <span>
                {row.status === 'PENDING'
                  ? ar ? 'مراجعة والبت' : 'Review & decide'
                  : ar ? 'عرض التفاصيل' : 'View details'}
              </span>
            </Button>
          </div>
        </div>
      </Card>
    </li>
  );
}
