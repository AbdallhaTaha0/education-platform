import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../../../auth';
import { Loading, Notice } from '../../../components/ui/Notice';
import { type PageInfo } from '../../../components/ui/Pagination';
import { CouponCreateForm, type CouponDiscountType } from './CouponCreateForm';
import { CouponDialogs, type CouponRedemptionRow } from './CouponDialogs';
import { CouponListCard } from './CouponListCard';
import { type CouponRow } from './types';

export function CouponsSection({ ar }: { ar: boolean }): JSX.Element {
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [couponPage, setCouponPage] = useState(1);
  const [couponPageSize, setCouponPageSize] = useState(10);
  const [couponPagination, setCouponPagination] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const [couponSearch, setCouponSearch] = useState('');
  const [couponActiveFilter, setCouponActiveFilter] = useState<'all' | 'true' | 'false'>('all');
  const [couponTypeFilter, setCouponTypeFilter] = useState('');
  const [editingCoupon, setEditingCoupon] = useState<CouponRow | null>(null);
  const [editMaxUses, setEditMaxUses] = useState('');
  const [editExpiresAt, setEditExpiresAt] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editBusy, setEditBusy] = useState(false);
  const [deletingCoupon, setDeletingCoupon] = useState<CouponRow | null>(null);
  const [redemptionsCoupon, setRedemptionsCoupon] = useState<CouponRow | null>(null);
  const [redemptionsRows, setRedemptionsRows] = useState<CouponRedemptionRow[]>([]);
  const [redemptionsLoading, setRedemptionsLoading] = useState(false);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<CouponDiscountType>('PERCENT');
  const [discountInput, setDiscountInput] = useState('20');
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [togglingCouponId, setTogglingCouponId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const loadSeqRef = useRef(0);
  const [debouncedSearch, setDebouncedSearch] = useState(couponSearch);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(couponSearch), 250);
    return () => clearTimeout(timer);
  }, [couponSearch]);

  const loadCoupons = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(couponPage),
        pageSize: String(couponPageSize),
      });
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());
      if (couponActiveFilter !== 'all') params.set('active', couponActiveFilter);
      if (couponTypeFilter) params.set('discountType', couponTypeFilter);
      const res = await apiFetch<{ data: { coupons: CouponRow[]; pagination?: PageInfo } }>(
        `/admin/ops/coupons?${params.toString()}`,
        { retryOnAuth: true },
      );
      if (seq !== loadSeqRef.current) return;
      setCoupons(res.data.coupons);
      if (res.data.pagination) {
        setCouponPagination(res.data.pagination);
        setCouponPage(res.data.pagination.page);
      } else {
        setCouponPagination({ page: 1, pageSize: couponPageSize, total: res.data.coupons.length });
      }
    } catch {
      if (seq !== loadSeqRef.current) return;
      setMsg({
        kind: 'error',
        text: ar ? 'تعذر تحميل البيانات حاليًا. حاول مرة أخرى.' : 'Could not load data right now. Please retry.',
      });
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [ar, couponActiveFilter, couponPage, couponPageSize, debouncedSearch, couponTypeFilter]);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  async function saveCouponEdit(): Promise<void> {
    if (!editingCoupon || editBusy) return;
    setEditBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/admin/ops/coupons/${editingCoupon.id}`, {
        method: 'PATCH',
        retryOnAuth: true,
        body: {
          active: editActive,
          maxRedemptions: editMaxUses.trim() ? Number(editMaxUses) : null,
          expiresAt: editExpiresAt ? `${editExpiresAt}T23:59:59Z` : null,
        },
      });
      setEditingCoupon(null);
      setMsg({ kind: 'success', text: ar ? 'تم تحديث بيانات الكوبون.' : 'Coupon updated.' });
      await loadCoupons();
    } catch (err) {
      setMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : ar ? 'تعذّر تحديث الكوبون.' : 'Failed to update coupon.',
      });
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmDeleteCoupon(): Promise<void> {
    if (!deletingCoupon) return;
    const target = deletingCoupon;
    setDeletingCoupon(null);
    setMsg(null);
    try {
      await apiFetch(`/admin/ops/coupons/${target.id}`, { method: 'DELETE', retryOnAuth: true });
      setMsg({ kind: 'success', text: ar ? `تم حذف الكوبون ${target.code}.` : `Coupon ${target.code} deleted.` });
      await loadCoupons();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'COUPON_HAS_REDEMPTIONS') {
        setMsg({
          kind: 'error',
          text: ar
            ? 'لا يمكن حذف كوبون تم استخدامه سابقًا. يمكنك تعطيله بدلًا من حذفه.'
            : 'Cannot delete a coupon that has already been redeemed. Disable it instead.',
        });
      } else {
        setMsg({
          kind: 'error',
          text: err instanceof ApiError ? err.message : ar ? 'تعذّر حذف الكوبون.' : 'Failed to delete coupon.',
        });
      }
    }
  }

  async function openCouponRedemptions(row: CouponRow): Promise<void> {
    setRedemptionsCoupon(row);
    setRedemptionsRows([]);
    setRedemptionsLoading(true);
    try {
      const res = await apiFetch<{ data: { redemptions: CouponRedemptionRow[] } }>(
        `/admin/ops/coupons/${row.id}/redemptions?page=1&pageSize=50`,
        { retryOnAuth: true },
      );
      setRedemptionsRows(res.data.redemptions ?? []);
    } catch {
      setRedemptionsRows([]);
    } finally {
      setRedemptionsLoading(false);
    }
  }

  async function createCoupon(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (couponBusy) return;
    setCouponBusy(true);
    setMsg(null);
    try {
      const numeric = Number(discountInput);
      const discountValue = discountType === 'PERCENT' ? Math.round(numeric) : Math.round(numeric * 100);
      await apiFetch('/admin/ops/coupons', {
        method: 'POST',
        retryOnAuth: true,
        body: {
          code: code.trim().toUpperCase(),
          discountType,
          discountValue,
          maxRedemptions: maxUses.trim() ? Number(maxUses) : null,
          expiresAt: expiresAt ? `${expiresAt}T23:59:59Z` : null,
        },
      });
      setCode('');
      setMaxUses('');
      setExpiresAt('');
      setMsg({ kind: 'success', text: ar ? 'تم إنشاء كوبون الخصم بنجاح.' : 'Coupon created.' });
      await loadCoupons();
    } catch (err) {
      setMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : ar ? 'تعذر إنشاء الكوبون.' : 'Failed to create coupon.',
      });
    } finally {
      setCouponBusy(false);
    }
  }

  async function toggleCoupon(row: CouponRow): Promise<void> {
    if (togglingCouponId) return;
    setTogglingCouponId(row.id);
    setMsg(null);
    try {
      await apiFetch(`/admin/ops/coupons/${row.id}`, {
        method: 'PATCH',
        retryOnAuth: true,
        body: { active: !row.active },
      });
      setCoupons((prev) => prev.map((c) => (c.id === row.id ? { ...c, active: !row.active } : c)));
      setMsg({
        kind: 'success',
        text: !row.active
          ? ar ? `تم تفعيل الكوبون ${row.code}.` : `Coupon ${row.code} enabled.`
          : ar ? `تم تعطيل الكوبون ${row.code}.` : `Coupon ${row.code} disabled.`,
      });
    } catch {
      setMsg({ kind: 'error', text: ar ? 'تعذر تحديث حالة الكوبون.' : 'Could not update coupon.' });
    } finally {
      setTogglingCouponId(null);
    }
  }

  return (
    <>
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
      {loading ? <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} /> : null}
      <div className="space-y-4">
        <CouponCreateForm
          ar={ar} code={code} setCode={setCode} discountType={discountType} setDiscountType={setDiscountType}
          discountInput={discountInput} setDiscountInput={setDiscountInput} maxUses={maxUses} setMaxUses={setMaxUses}
          expiresAt={expiresAt} setExpiresAt={setExpiresAt} couponBusy={couponBusy} onSubmit={createCoupon}
        />
        <CouponListCard
          ar={ar} coupons={coupons} couponSearch={couponSearch} setCouponSearch={setCouponSearch}
          couponActiveFilter={couponActiveFilter} setCouponActiveFilter={setCouponActiveFilter}
          couponTypeFilter={couponTypeFilter} setCouponTypeFilter={setCouponTypeFilter}
          setCouponPage={setCouponPage} setCouponPageSize={setCouponPageSize} couponPagination={couponPagination}
          loading={loading} togglingCouponId={togglingCouponId}
          onOpenRedemptions={(c) => void openCouponRedemptions(c)}
          onEdit={(c) => {
            setEditingCoupon(c);
            setEditActive(c.active);
            setEditMaxUses(c.maxRedemptions !== null ? String(c.maxRedemptions) : '');
            setEditExpiresAt(c.expiresAt ? c.expiresAt.slice(0, 10) : '');
          }}
          onToggle={(c) => void toggleCoupon(c)}
          onDelete={setDeletingCoupon}
        />
        <CouponDialogs
          ar={ar} editingCoupon={editingCoupon} setEditingCoupon={setEditingCoupon}
          editMaxUses={editMaxUses} setEditMaxUses={setEditMaxUses}
          editExpiresAt={editExpiresAt} setEditExpiresAt={setEditExpiresAt}
          editActive={editActive} setEditActive={setEditActive} editBusy={editBusy} onSaveEdit={saveCouponEdit}
          redemptionsCoupon={redemptionsCoupon} setRedemptionsCoupon={setRedemptionsCoupon}
          redemptionsLoading={redemptionsLoading} redemptionsRows={redemptionsRows}
          deletingCoupon={deletingCoupon} setDeletingCoupon={setDeletingCoupon} onConfirmDelete={confirmDeleteCoupon}
        />
      </div>
    </>
  );
}
