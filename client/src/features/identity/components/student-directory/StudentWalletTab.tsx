import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../auth';
import { Button } from '../../../../components/ui/Button';
import { IconWallet } from '../../../../components/ui/Icons';
import { Notice } from '../../../../components/ui/Notice';
import { formatDate, formatMoney } from '../../../../utils/format';
import type { StudentWalletPayload } from './types';

interface StudentWalletTabProps {
  studentId: string;
  ar: boolean;
  refreshKey: number;
  onAdjustWallet: () => void;
}

export function StudentWalletTab({
  studentId,
  ar,
  refreshKey,
  onAdjustWallet,
}: StudentWalletTabProps): JSX.Element {
  const [data, setData] = useState<StudentWalletPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);
    void apiFetch<{ data: StudentWalletPayload }>(`/admin/students/${studentId}/wallet`, {
      retryOnAuth: true,
    })
      .then((res) => {
        if (active) setData(res.data);
      })
      .catch(() => {
        if (active) {
          setError(
            ar ? 'تعذّر تحميل بيانات المحفظة الآن. حاول مرة أخرى.' : 'Could not load wallet details right now.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studentId, refreshKey, ar]);

  return (
    <div
      id="student-drawer-panel-wallet"
      role="tabpanel"
      aria-labelledby="student-drawer-tab-wallet"
      className="space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <IconWallet size={16} />
          <p className="text-sm font-bold text-ink">
            {ar ? 'المحفظة وسجل المشتريات' : 'Wallet & purchase history'}
          </p>
        </div>
        <Button type="button" size="sm" variant="admin" onClick={onAdjustWallet}>
          <span>{ar ? 'تعديل الرصيد' : 'Adjust wallet'}</span>
        </Button>
      </div>

      {loading ? (
        <p className="text-muted">{ar ? 'جاري التحميل…' : 'Loading…'}</p>
      ) : error ? (
        <Notice kind="error" inline>{error}</Notice>
      ) : data ? (
        <div className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-field/50 p-3.5">
              <p className="text-muted">{ar ? 'الرصيد الحالي' : 'Current balance'}</p>
              <p className="mt-1 text-lg font-extrabold tabular-nums text-primary-strong">
                {formatMoney(data.balancePiastres, ar)}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-field/50 p-3.5">
              <p className="text-muted">{ar ? 'مطابقة دفتر القيود' : 'Ledger reconciliation'}</p>
              <p className={`mt-1 text-sm font-bold ${data.matches ? 'text-success-fg' : 'text-error-fg'}`}>
                {formatMoney(data.ledgerBalancePiastres, ar)}{' '}
                {data.matches ? (ar ? '(متطابق)' : '(Matched)') : ar ? '(غير متطابق)' : '(Mismatch)'}
              </p>
            </div>
          </div>

          <div>
            <p className="mb-1.5 font-bold text-ink">
              {ar ? 'آخر قيود المحفظة' : 'Recent ledger entries'}
            </p>
            {data.entries.length === 0 ? (
              <p className="text-muted">{ar ? 'لا توجد حركات مسجّلة.' : 'No ledger entries.'}</p>
            ) : (
              <ul className="max-h-56 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border bg-surface px-3">
                {data.entries.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-2 py-2.5 tabular-nums">
                    <span className="truncate text-muted">{entry.entryType} · {entry.refType}</span>
                    <span className={`font-bold ${entry.amountPiastres >= 0 ? 'text-success-fg' : 'text-ink'}`}>
                      {entry.amountPiastres >= 0 ? '+' : ''}{formatMoney(entry.amountPiastres, ar)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-1.5 font-bold text-ink">
              {ar ? `مشتريات الكورسات (${data.purchases.length})` : `Course purchases (${data.purchases.length})`}
            </p>
            {data.purchases.length === 0 ? (
              <p className="text-muted">{ar ? 'لا توجد مشتريات كورسات.' : 'No course purchases.'}</p>
            ) : (
              <ul className="max-h-48 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border bg-surface px-3">
                {data.purchases.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2.5 tabular-nums">
                    <span className="truncate font-mono text-muted">
                      <bdi dir="ltr">{p.courseId.slice(0, 8)}</bdi> · {formatDate(p.createdAt, ar)}
                    </span>
                    <span className="font-bold text-ink">{formatMoney(p.pricePiastres, ar)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {data.packagePurchases && data.packagePurchases.length > 0 ? (
            <div>
              <p className="mb-1.5 font-bold text-ink">
                {ar
                  ? `مشتريات الباقات (${data.packagePurchases.length})`
                  : `Package purchases (${data.packagePurchases.length})`}
              </p>
              <ul className="max-h-48 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border bg-surface px-3">
                {data.packagePurchases.map((pkg) => (
                  <li key={pkg.id} className="flex items-center justify-between gap-2 py-2.5 tabular-nums">
                    <span className="truncate text-muted">
                      {(ar ? pkg.titleAr : pkg.titleEn) || pkg.id.slice(0, 8)} ·{' '}
                      {formatDate(pkg.createdAt, ar)}
                    </span>
                    <span className="font-bold text-ink">{formatMoney(pkg.pricePiastres, ar)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
