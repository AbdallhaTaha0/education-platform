import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { IconBook, IconClock, IconPlus } from '../../../components/ui/Icons';
import { EmptyState, Notice } from '../../../components/ui/Notice';
import { Pagination, type PageInfo } from '../../../components/ui/Pagination';
import { WalletRowsSkeleton } from '../../../components/ui/Skeletons';
import { useLang } from '../../../i18n';
import { displayDeadline } from '../../academic/model';
import type { fetchMyPurchases } from '../../purchase/api/client';
import type { PaymentInstruction, RechargeRequestView } from '../types/models';
import { Money } from './Money';
import { RequestStatus } from './RequestStatus';

interface WalletHistorySectionProps {
  walletTab: 'requests' | 'transactions';
  onTabChange: (tab: 'requests' | 'transactions') => void;
  requests: RechargeRequestView[];
  loading: boolean;
  instructions: PaymentInstruction[] | null;
  pagination: PageInfo;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  txRows: Awaited<ReturnType<typeof fetchMyPurchases>> | null;
  txLoading: boolean;
  txError?: boolean;
  onRetryTx?: () => void;
  go: (hash: string) => void;
}

export function WalletHistorySection({
  walletTab,
  onTabChange,
  requests,
  loading,
  instructions,
  pagination,
  onPage,
  onPageSize,
  txRows,
  txLoading,
  txError = false,
  onRetryTx,
  go,
}: WalletHistorySectionProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';

  return (
    <>
      <div
        role="tablist"
        aria-label={ar ? 'أقسام المحفظة' : 'Wallet sections'}
        className="mt-8 flex gap-1 rounded-xl border border-border bg-field p-1 md:hidden"
      >
        {(
          [
            ['requests', ar ? 'طلبات الشحن' : 'Recharge requests'],
            ['transactions', ar ? 'سجل المعاملات' : 'Transactions'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`wallet-tab-${id}`}
            aria-selected={walletTab === id}
            aria-controls={`wallet-panel-${id}`}
            onClick={() => onTabChange(id)}
            className={`min-h-[44px] flex-1 rounded-lg px-3 py-2 text-sm font-bold transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
              walletTab === id ? 'bg-primary text-primary-ink' : 'text-muted hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id="wallet-panel-requests"
        aria-labelledby="wallet-tab-requests"
        className={walletTab === 'requests' ? undefined : 'max-md:hidden'}
      >
        <h2 className="mt-8 section-title text-ink max-md:hidden">{t.rechargeHistory}</h2>
        {requests.length === 0 && !loading ? (
          <div className="mt-3">
            <EmptyState
              text={t.rechargeEmpty}
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={instructions !== null && instructions.length === 0}
                  onClick={() => go('#/wallet/recharge')}
                >
                  <IconPlus size={15} />
                  <span>{ar ? 'اشحن محفظتك' : 'Recharge wallet'}</span>
                </Button>
              }
            />
          </div>
        ) : null}
        <ul className="mt-3 space-y-3">
          {requests.map((request) => (
            <li key={request.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 rounded-2xl !p-4 sm:!p-5">
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-extrabold text-ink">
                    <Money piastres={request.amountPiastres} />
                  </p>
                  <p className="mt-0.5 truncate text-sm text-ink/80">
                    <span dir="ltr" className="inline-block">{request.proofFilename}</span>
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-ink/70 tabular-nums">
                    <IconClock size={13} />
                    <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                      {displayDeadline(request.createdAt, lang)}
                    </span>
                  </p>
                  {request.status === 'REJECTED' ? (
                    <div className="mt-2 space-y-2">
                      {request.rejectReason ? (
                        <p className="text-xs font-semibold text-error-fg">{request.rejectReason}</p>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            go(`#/wallet/recharge?amount=${Math.ceil(request.amountPiastres / 100)}`)
                          }
                        >
                          {ar ? 'إرسال طلب جديد' : 'Submit new request'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          data-testid="wallet-rejected-support"
                          onClick={() => go('#/support')}
                        >
                          {ar ? 'تواصل مع الدعم' : 'Contact support'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
                <RequestStatus status={request.status} />
              </Card>
            </li>
          ))}
        </ul>
        {pagination.total > pagination.pageSize || pagination.page > 1 ? (
          <Pagination
            {...pagination}
            id="wallet-requests"
            onPage={onPage}
            onSize={onPageSize}
            disabled={loading}
          />
        ) : null}
      </div>

      <div
        role="tabpanel"
        id="wallet-panel-transactions"
        aria-labelledby="wallet-tab-transactions"
        className={`md:hidden ${walletTab === 'transactions' ? '' : 'hidden'}`}
      >
        {txLoading ? (
          <div className="mt-4">
            <WalletRowsSkeleton label={t.loading} />
          </div>
        ) : txError ? (
          <div className="mt-4 space-y-3">
            <Notice kind="error">
              {ar
                ? 'تعذّر تحميل سجل المعاملات حاليًا. حاول مرة أخرى.'
                : 'Could not load purchase transactions right now. Please try again.'}
            </Notice>
            {onRetryTx ? (
              <Button size="sm" variant="secondary" onClick={onRetryTx}>
                {ar ? 'إعادة المحاولة' : 'Try again'}
              </Button>
            ) : null}
          </div>
        ) : txRows !== null && txRows.length > 0 ? (
          <ul className="fayq-fade-in mt-4 space-y-3">
            {txRows.map((row) => (
              <li key={row.id}>
                <Card className="flex items-center justify-between gap-3 rounded-2xl !p-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-extrabold text-ink">
                      {(ar ? row.subjectNameAr : row.subjectNameEn) ||
                        (ar ? row.teacherNameAr : row.teacherNameEn) ||
                        t.purchaseHistory}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted tabular-nums">
                      <IconClock size={13} />
                      <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                        {displayDeadline(row.createdAt, lang)}
                      </span>
                    </p>
                  </div>
                  <p className="shrink-0 text-base font-extrabold text-ink tabular-nums">
                    <Money piastres={row.pricePiastres} />
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        ) : txRows !== null ? (
          <div className="mt-4">
            <EmptyState
              text={ar ? 'لا توجد معاملات شراء بعد.' : 'No purchase transactions yet.'}
              action={
                <Button size="sm" variant="secondary" onClick={() => go('#/courses')}>
                  <IconBook size={15} />
                  <span>{ar ? 'تصفّح الدورات' : 'Browse courses'}</span>
                </Button>
              }
            />
          </div>
        ) : null}
      </div>
    </>
  );
}
