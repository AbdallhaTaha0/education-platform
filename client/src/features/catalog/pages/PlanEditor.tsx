import { useState, type FormEvent } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card } from '../../../components/ui/Card';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { IconCheck, IconEdit, IconPlus, IconTrash } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { PriceDisplay } from '../components/PriceDisplay';
import { createPlan, patchPlan, removePlan } from '../api/client';
import type { AdminPlan } from '../types/models';
import { AccessFields, type AccessDraft } from '../../academic/AccessFields';
import { cairoDeadlineInput, cairoWallTime, moneyInput } from '../../academic/model';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';

const initialAccess: AccessDraft = { mode: 'DURATION', duration: '90', deadline: '' };

export function PlanEditor({
  courseId,
  plans,
  onChanged,
}: {
  courseId: string;
  plans: AdminPlan[];
  onChanged: () => Promise<void>;
}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [editing, setEditing] = useState<string | null>(null);
  const [current, setCurrent] = useState('');
  const [previous, setPrevious] = useState('');
  const [access, setAccess] = useState<AccessDraft>(initialAccess);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<AdminPlan | null>(null);
  const [baseline, setBaseline] = useState(
    JSON.stringify({ current: '', previous: '', access: initialAccess }),
  );
  const discard = useUnsavedChanges(
    JSON.stringify({ current, previous, access }) !== baseline,
    ar
      ? 'تعديلات السعر ومدة الاشتراك لسه ما اتحفظتش. متأكد إنك عايز تخرج؟'
      : 'The price/access offer is unsaved. Leave without saving?',
  );

  function reset() {
    setEditing(null);
    setCurrent('');
    setPrevious('');
    setAccess(initialAccess);
    setBaseline(JSON.stringify({ current: '', previous: '', access: initialAccess }));
  }

  async function edit(plan: AdminPlan) {
    if (!(await discard())) return;
    setBaseline(
      JSON.stringify({
        current: (plan.currentPricePiastres / 100).toFixed(2),
        previous:
          plan.previousPricePiastres === null ? '' : (plan.previousPricePiastres / 100).toFixed(2),
        access: {
          mode: plan.accessMode ?? 'DURATION',
          duration: String(plan.durationDays ?? ''),
          deadline: plan.accessEndsAt ? cairoWallTime(plan.accessEndsAt) : '',
        },
      }),
    );
    setEditing(plan.id);
    setCurrent((plan.currentPricePiastres / 100).toFixed(2));
    setPrevious(
      plan.previousPricePiastres === null ? '' : (plan.previousPricePiastres / 100).toFixed(2),
    );
    setAccess({
      mode: plan.accessMode ?? 'DURATION',
      duration: String(plan.durationDays ?? ''),
      deadline: plan.accessEndsAt ? cairoWallTime(plan.accessEndsAt) : '',
    });
    setError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        currentPricePiastres: moneyInput(current, true),
        previousPricePiastres: previous === '' ? null : moneyInput(previous),
        accessMode: access.mode,
        durationDays: access.mode === 'DURATION' ? Number(access.duration) : null,
        accessEndsAt: ['DURATION', 'UNTIL_REMOVAL'].includes(access.mode)
          ? null
          : cairoDeadlineInput(access.deadline),
      };
      if (editing) await patchPlan(editing, body);
      else await createPlan(courseId, body);
      await onChanged();
      reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'VALIDATION_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await removePlan(id);
      await onChanged();
      if (editing === id) reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
      setRemoveTarget(null);
    }
  }

  return (
    <Card className="mt-4 rounded-2xl border-border bg-surface !p-5 sm:!p-6">
      <h2 className="text-xl font-extrabold text-ink">{ar ? 'الأسعار ومدة الاشتراك' : 'Price and access terms'}</h2>
      <p className="mt-1.5 text-sm text-muted">
        {ar
          ? 'سعر الاشتراك ومدته بيتسجلوا للطالب وقت الشراء. أي تعديل هنا مش بيأثر على اشتراكات الطلاب القديمة.'
          : 'Access terms are saved at purchase. Later edits do not change existing purchased access.'}
      </p>
      {error ? (
        <div className="mt-4">
          <Notice kind="error">{localizeCode(t, error)}</Notice>
        </div>
      ) : null}

      <PaginatedCollection as="ul" id="price-plans" className="mt-4 space-y-3 tabular-nums">
        {plans.map((plan) => (
          <li
            key={plan.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-field/60 p-3.5"
          >
            <div className="min-w-0 flex-1">
              <PriceDisplay
                current={plan.currentPricePiastres}
                previous={plan.previousPricePiastres}
                durationDays={plan.durationDays}
                accessEndsAt={plan.accessEndsAt}
                accessMode={plan.accessMode}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => edit(plan)}>
                <IconEdit size={15} />
                <span>{t.actionEdit}</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setRemoveTarget(plan)}
              >
                <IconTrash size={15} />
                <span>{t.actionRemove}</span>
              </Button>
            </div>
          </li>
        ))}
      </PaginatedCollection>

      <ConfirmDialog
        open={removeTarget !== null}
        title={ar ? 'حذف خطة الاشتراك؟' : 'Remove price offer?'}
        body={
          ar
            ? `عرض السعر (${((removeTarget?.currentPricePiastres ?? 0) / 100).toFixed(2)} ج.م) هيتشال من الاشتراكات الجديدة. الطلاب اللي اشتروا قبل كده اشتراكهم بيفضل زي ما هو.`
            : `The EGP ${((removeTarget?.currentPricePiastres ?? 0) / 100).toFixed(2)} offer will be removed for new purchases. Existing purchased access does not change.`
        }
        confirmLabel={ar ? 'تأكيد الإزالة' : 'Confirm removal'}
        cancelLabel={t.actionCancel}
        onConfirm={() => {
          if (removeTarget) void remove(removeTarget.id);
        }}
        onCancel={() => {
          if (!busy) setRemoveTarget(null);
        }}
      />

      <form
        onSubmit={(event) => void submit(event)}
        className="mt-6 space-y-4 rounded-xl border border-admin-border/70 bg-admin-surface p-4 sm:p-5"
      >
        <h3 className="text-base font-extrabold text-ink">
          {editing ? t.actionEdit : t.actionAddPlan}
        </h3>
        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            data-testid="plan-free"
            disabled={busy}
            checked={/^0(?:\.0{1,2})?$/.test(current)}
            onChange={(event) => setCurrent(event.target.checked ? '0' : '')}
            className="h-4 w-4"
          />
          <span>{ar ? 'مجاني — من غير دفع' : 'Free — no payment'}</span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="plan-current" label={t.fieldCurrentPrice} className="!mb-0">
            <input
              id="plan-current"
              dir="ltr"
              required
              inputMode="decimal"
              className={`${textInputClassName(false)} tabular-nums`}
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </Field>
          <Field
            id="plan-previous"
            label={`${t.fieldPreviousPrice} (${ar ? 'اختياري' : 'optional'})`}
            className="!mb-0"
          >
            <input
              id="plan-previous"
              dir="ltr"
              inputMode="decimal"
              className={`${textInputClassName(false)} tabular-nums`}
              value={previous}
              onChange={(e) => setPrevious(e.target.value)}
            />
          </Field>
        </div>
        <AccessFields value={access} onChange={setAccess} prefix="plan" />
        <FormActions>
          <Button variant="admin" disabled={busy} type="submit">
            {editing ? <IconCheck size={16} /> : <IconPlus size={16} />}
            <span>{editing ? t.submitSave : t.actionAddPlan}</span>
          </Button>
          {editing ? (
            <Button
              disabled={busy}
              type="button"
              variant="secondary"
              onClick={() => {
                void discard().then((ok) => {
                  if (ok) {
                    reset();
                    setError(null);
                  }
                });
              }}
            >
              {t.actionCancel}
            </Button>
          ) : null}
        </FormActions>
      </form>
    </Card>
  );
}
