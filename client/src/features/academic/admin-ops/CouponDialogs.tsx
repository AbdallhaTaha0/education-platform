import { Button } from '../../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../../components/ui/Dialog';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { Loading } from '../../../components/ui/Notice';
import { formatDateTime, formatMoney } from '../../../utils/format';
import { type CouponRow } from './types';

export interface CouponRedemptionRow {
  id: string;
  studentName: string;
  studentEmail: string;
  discountPiastres: number;
  createdAt: string;
}

interface CouponDialogsProps {
  ar: boolean;
  editingCoupon: CouponRow | null;
  setEditingCoupon: (row: CouponRow | null) => void;
  editMaxUses: string;
  setEditMaxUses: (val: string) => void;
  editExpiresAt: string;
  setEditExpiresAt: (val: string) => void;
  editActive: boolean;
  setEditActive: (val: boolean) => void;
  editBusy: boolean;
  onSaveEdit: () => Promise<void>;
  redemptionsCoupon: CouponRow | null;
  setRedemptionsCoupon: (row: CouponRow | null) => void;
  redemptionsLoading: boolean;
  redemptionsRows: CouponRedemptionRow[];
  deletingCoupon: CouponRow | null;
  setDeletingCoupon: (row: CouponRow | null) => void;
  onConfirmDelete: () => Promise<void>;
}

export function CouponDialogs(props: CouponDialogsProps): JSX.Element {
  const {
    ar, editingCoupon, setEditingCoupon, editMaxUses, setEditMaxUses,
    editExpiresAt, setEditExpiresAt, editActive, setEditActive, editBusy, onSaveEdit,
    redemptionsCoupon, setRedemptionsCoupon, redemptionsLoading, redemptionsRows,
    deletingCoupon, setDeletingCoupon, onConfirmDelete,
  } = props;

  return (
    <>
      <Dialog
        open={editingCoupon !== null}
        title={ar ? `تعديل الكوبون ${editingCoupon?.code ?? ''}` : `Edit coupon ${editingCoupon?.code ?? ''}`}
        onClose={() => setEditingCoupon(null)}
      >
        <div className="space-y-3 text-start">
          <Field
            id="edit-coupon-max"
            label={ar ? 'الحد الأقصى للاستخدام (فارغ = غير محدود)' : 'Max redemptions (blank = unlimited)'}
          >
            <input
              id="edit-coupon-max"
              type="number"
              min={editingCoupon ? Math.max(1, editingCoupon.redeemedCount) : 1}
              value={editMaxUses}
              onChange={(e) => setEditMaxUses(e.target.value)}
              className={textInputClassName(false, 'tabular-nums')}
            />
          </Field>
          <Field id="edit-coupon-exp" label={ar ? 'تاريخ الانتهاء' : 'Expiry date'}>
            <FayqDatePicker id="edit-coupon-exp" value={editExpiresAt} onChange={setEditExpiresAt} />
          </Field>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              checked={editActive}
              onChange={(e) => setEditActive(e.target.checked)}
            />
            <span>{ar ? 'الكوبون نشط' : 'Active'}</span>
          </label>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="button" size="sm" variant="admin" disabled={editBusy} onClick={() => void onSaveEdit()}>
              {editBusy ? (ar ? 'جاري الحفظ…' : 'Saving…') : ar ? 'حفظ التعديلات' : 'Save changes'}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditingCoupon(null)}>
              {ar ? 'إلغاء' : 'Cancel'}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={redemptionsCoupon !== null}
        title={ar ? `استخدامات الكوبون ${redemptionsCoupon?.code ?? ''}` : `Redemptions for ${redemptionsCoupon?.code ?? ''}`}
        onClose={() => setRedemptionsCoupon(null)}
      >
        <div className="space-y-3 text-start">
          {redemptionsLoading ? (
            <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} />
          ) : redemptionsRows.length === 0 ? (
            <p className="text-sm text-muted">{ar ? 'لا توجد استخدامات مسجّلة.' : 'No redemptions yet.'}</p>
          ) : (
            <ul className="max-h-72 divide-y divide-border/70 overflow-y-auto text-sm">
              {redemptionsRows.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-ink">{r.studentName}</p>
                    <p dir="ltr" className="truncate font-mono text-xs text-muted">{r.studentEmail}</p>
                  </div>
                  <div className="shrink-0 text-end tabular-nums">
                    <p className="font-bold text-primary-strong">{formatMoney(r.discountPiastres, ar)}</p>
                    <p className="text-[11px] text-muted">{formatDateTime(r.createdAt, ar)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Button type="button" size="sm" variant="secondary" onClick={() => setRedemptionsCoupon(null)}>
            {ar ? 'إغلاق' : 'Close'}
          </Button>
        </div>
      </Dialog>

      <ConfirmDialog
        open={deletingCoupon !== null}
        title={ar ? 'حذف الكوبون' : 'Delete coupon'}
        body={
          ar
            ? `هل تريد حذف الكوبون ${deletingCoupon?.code ?? ''} نهائيًا؟ (الكوبونات المستخدمة لا يمكن حذفها)`
            : `Permanently delete coupon ${deletingCoupon?.code ?? ''}? (Redeemed coupons cannot be deleted.)`
        }
        confirmLabel={ar ? 'حذف' : 'Delete'}
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onConfirm={() => void onConfirmDelete()}
        onCancel={() => setDeletingCoupon(null)}
      />
    </>
  );
}
