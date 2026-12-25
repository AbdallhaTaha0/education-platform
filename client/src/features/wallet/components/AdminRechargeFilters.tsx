import { Button } from '../../../components/ui/Button';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { Field, adornedInputClassName } from '../../../components/ui/Field';
import { IconClose, IconSearch } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import type { AdminRechargeRow, RechargeStatus } from '../types/models';

export type AdminRechargeStatusFilter = '' | RechargeStatus;
export type AdminRechargeChannelFilter = '' | AdminRechargeRow['channel'];

interface AdminRechargeFiltersProps {
  search: string;
  date: string;
  filter: AdminRechargeStatusFilter;
  channelFilter: AdminRechargeChannelFilter;
  totalCount: number;
  loading: boolean;
  busy: boolean;
  exportBusy: boolean;
  channelBadgeLabel: (ch: AdminRechargeRow['channel']) => string;
  onSearchChange: (val: string) => void;
  onDateChange: (val: string) => void;
  onFilterChange: (val: AdminRechargeStatusFilter) => void;
  onChannelChange: (val: AdminRechargeChannelFilter) => void;
  onClearFilters: () => void;
  onRefresh: () => void;
  onExportCsv: () => void;
}

export function AdminRechargeFilters({
  search,
  date,
  filter,
  channelFilter,
  totalCount,
  loading,
  busy,
  exportBusy,
  channelBadgeLabel,
  onSearchChange,
  onDateChange,
  onFilterChange,
  onChannelChange,
  onClearFilters,
  onRefresh,
  onExportCsv,
}: AdminRechargeFiltersProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  return (
    <div className="my-4 rounded-2xl border border-border bg-field/40 p-4">
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Field
          id="recharge-request-search"
          label={
            ar
              ? 'ابحث بالاسم أو الهاتف أو المرجع أو بريد الطالب'
              : 'Search by sender, phone, reference, or student'
          }
          startAdornment={<IconSearch size={16} />}
          className="!mb-0"
        >
          <input
            id="recharge-request-search"
            maxLength={100}
            className={adornedInputClassName()}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </Field>
        <Field
          id="recharge-request-date"
          label={ar ? 'تاريخ التحويل' : 'Transfer date'}
          className="!mb-0"
        >
          <FayqDatePicker
            id="recharge-request-date"
            value={date}
            onChange={onDateChange}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          {search || date || channelFilter ? (
            <Button variant="secondary" size="sm" onClick={onClearFilters}>
              <IconClose size={15} />
              <span>{ar ? 'مسح التصفية' : 'Clear filters'}</span>
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            disabled={loading || busy}
            onClick={onRefresh}
          >
            {ar ? 'تحديث النتائج' : 'Refresh results'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            data-testid="admin-recharge-export-csv"
            disabled={exportBusy}
            onClick={onExportCsv}
          >
            {exportBusy
              ? ar ? 'جاري التصدير…' : 'Exporting…'
              : ar ? 'تصدير CSV' : 'Export CSV'}
          </Button>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3.5">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t.filterStatus}>
          {(['PENDING', 'APPROVED', 'REJECTED', ''] as AdminRechargeStatusFilter[]).map((value) => {
            const active = filter === value;
            return (
              <Button
                key={value === '' ? 'all' : value}
                size="sm"
                variant={active ? 'admin' : 'secondary'}
                aria-pressed={active}
                className={
                  active
                    ? '!border-admin/60 !bg-admin-selected !text-admin !shadow-none hover:!bg-admin-selected'
                    : ''
                }
                onClick={() => onFilterChange(value)}
              >
                {value === ''
                  ? t.filterAll
                  : value === 'PENDING'
                    ? t.rechargePending
                    : value === 'APPROVED'
                      ? t.rechargeApproved
                      : t.rechargeRejected}
              </Button>
            );
          })}
        </div>
        <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted">
          {ar ? `${totalCount} طلب` : `${totalCount} requests`}
        </span>
      </div>

      <div
        className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/50 pt-3"
        role="group"
        aria-label={ar ? 'تصفية بطريقة الدفع' : 'Filter by payment channel'}
      >
        <span className="w-full text-xs font-bold text-muted sm:w-auto">
          {ar ? 'طريقة الدفع:' : 'Channel:'}
        </span>
        {(['', 'INSTAPAY', 'MOBILE_WALLET', 'BANK_TRANSFER'] as const).map((ch) => {
          const active = channelFilter === ch;
          return (
            <Button
              key={ch || 'all-channels'}
              size="sm"
              variant={active ? 'admin' : 'secondary'}
              data-testid={`admin-recharge-channel-${ch || 'all'}`}
              aria-pressed={active}
              className={
                active
                  ? '!border-admin/60 !bg-admin-selected !text-admin !shadow-none hover:!bg-admin-selected'
                  : ''
              }
              onClick={() => onChannelChange(ch)}
            >
              {ch === '' ? t.filterAll : channelBadgeLabel(ch)}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
