import { StatusBadge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { textInputClassName } from '../../../components/ui/Field';
import { Pagination, type PageInfo } from '../../../components/ui/Pagination';
import { formatMoney, formatNumber } from '../../../utils/format';
import { type CouponRow } from './types';

interface CouponListCardProps {
  ar: boolean;
  coupons: CouponRow[];
  couponSearch: string;
  setCouponSearch: (val: string) => void;
  couponActiveFilter: 'all' | 'true' | 'false';
  setCouponActiveFilter: (val: 'all' | 'true' | 'false') => void;
  couponTypeFilter: string;
  setCouponTypeFilter: (val: string) => void;
  setCouponPage: (page: number) => void;
  setCouponPageSize: (size: number) => void;
  couponPagination: PageInfo;
  loading: boolean;
  togglingCouponId: string | null;
  onOpenRedemptions: (row: CouponRow) => void;
  onEdit: (row: CouponRow) => void;
  onToggle: (row: CouponRow) => void;
  onDelete: (row: CouponRow) => void;
}

export function CouponListCard(props: CouponListCardProps): JSX.Element {
  const {
    ar, coupons, couponSearch, setCouponSearch, couponActiveFilter, setCouponActiveFilter,
    couponTypeFilter, setCouponTypeFilter, setCouponPage, setCouponPageSize, couponPagination,
    loading, togglingCouponId, onOpenRedemptions, onEdit, onToggle, onDelete,
  } = props;

  return (
    <Card className="rounded-2xl border-border bg-surface !p-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <h3 className="text-base font-extrabold text-ink">
          {ar ? 'الكوبونات الحالية' : 'Existing coupons'}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            aria-label={ar ? 'بحث بالكود' : 'Search code'}
            placeholder={ar ? 'ابحث بالكود…' : 'Search code…'}
            value={couponSearch}
            onChange={(e) => {
              setCouponSearch(e.target.value.toUpperCase());
              setCouponPage(1);
            }}
            className={`${textInputClassName(false, 'font-mono uppercase')} w-40`}
          />
          <FayqSelect
            ariaLabel={ar ? 'الحالة' : 'Status'}
            value={couponActiveFilter}
            onChange={(val) => {
              setCouponActiveFilter(val as 'all' | 'true' | 'false');
              setCouponPage(1);
            }}
            options={[
              { value: 'all', label: ar ? 'الكل' : 'All' },
              { value: 'true', label: ar ? 'نشط' : 'Active' },
              { value: 'false', label: ar ? 'معطّل' : 'Disabled' },
            ]}
          />
          <FayqSelect
            ariaLabel={ar ? 'النوع' : 'Type'}
            value={couponTypeFilter}
            onChange={(val) => {
              setCouponTypeFilter(val);
              setCouponPage(1);
            }}
            options={[
              { value: '', label: ar ? 'كل الأنواع' : 'All types' },
              { value: 'PERCENT', label: ar ? 'نسبة' : 'Percent' },
              { value: 'FIXED_PIASTRES', label: ar ? 'مبلغ ثابت' : 'Fixed' },
              { value: 'WALLET_CREDIT_PIASTRES', label: ar ? 'شحن محفظة' : 'Wallet credit' },
            ]}
          />
        </div>
      </div>

      {coupons.length === 0 ? (
        <p className="text-sm text-muted">{ar ? 'لا توجد كوبونات مطابقة.' : 'No matching coupons.'}</p>
      ) : (
        <ul className="divide-y divide-border/70">
          {coupons.map((c) => {
            const exhausted = c.maxRedemptions !== null && c.redeemedCount >= c.maxRedemptions;
            const tone = exhausted ? 'warning' : c.active ? 'success' : 'neutral';
            const label = exhausted
              ? ar ? 'انتهى الحد' : 'Limit reached'
              : c.active ? (ar ? 'نشط' : 'Active') : ar ? 'معطّل' : 'Disabled';
            return (
              <li
                key={c.id}
                className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-base font-extrabold text-ink">
                      <span dir="ltr" className="inline-block">{c.code}</span>
                    </p>
                    <StatusBadge tone={tone} className="text-[11px]">{label}</StatusBadge>
                  </div>
                  <p className="text-xs text-muted tabular-nums">
                    {c.discountType === 'PERCENT'
                      ? `${c.discountValue}%`
                      : c.discountType === 'WALLET_CREDIT_PIASTRES'
                        ? `${ar ? 'شحن محفظة:' : 'Wallet credit:'} ${formatMoney(c.discountValue, ar)}`
                        : formatMoney(c.discountValue, ar)}{' '}
                    · {ar ? 'مستخدم:' : 'Used:'} {formatNumber(c.redeemedCount, ar)}
                    {c.maxRedemptions ? `/${formatNumber(c.maxRedemptions, ar)}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => onOpenRedemptions(c)}>
                    {ar ? 'الاستخدامات' : 'Redemptions'}
                  </Button>
                  <Button type="button" size="sm" variant="secondary" onClick={() => onEdit(c)}>
                    {ar ? 'تعديل' : 'Edit'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={togglingCouponId === c.id}
                    onClick={() => onToggle(c)}
                  >
                    {togglingCouponId === c.id
                      ? ar ? 'جاري التحديث…' : 'Updating…'
                      : c.active ? (ar ? 'تعطيل' : 'Disable') : ar ? 'تفعيل' : 'Enable'}
                  </Button>
                  <Button type="button" size="sm" variant="danger" onClick={() => onDelete(c)}>
                    {ar ? 'حذف' : 'Delete'}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {couponPagination.total > couponPagination.pageSize ? (
        <div className="mt-4">
          <Pagination
            {...couponPagination}
            id="admin-coupons"
            disabled={loading}
            onPage={setCouponPage}
            onSize={(size) => {
              setCouponPageSize(size);
              setCouponPage(1);
            }}
          />
        </div>
      ) : null}
    </Card>
  );
}
