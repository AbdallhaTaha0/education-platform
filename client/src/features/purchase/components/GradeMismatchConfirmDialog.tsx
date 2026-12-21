import { useEffect, useRef, useState } from 'react';
import type { Lang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { IconAlert, IconArrowEnd, IconCheck } from '../../../components/ui/Icons';
import { formatEgp } from '../../catalog/types/models';
import { gradeFullLabel, gradeLabel, type CanonicalGrade } from '../../academic/model';

export interface GradeMismatchGateState {
  step: 1 | 2 | 3;
  ackDifferentGrade: boolean;
  ackResponsibility: boolean;
  ackFinal: boolean;
}

export const INITIAL_GRADE_MISMATCH_STATE: GradeMismatchGateState = {
  step: 1,
  ackDifferentGrade: false,
  ackResponsibility: false,
  ackFinal: false,
};

export function canAdvanceStep2(state: Pick<GradeMismatchGateState, 'ackDifferentGrade' | 'ackResponsibility'>): boolean {
  return state.ackDifferentGrade && state.ackResponsibility;
}

export function canSubmitStep3(state: Pick<GradeMismatchGateState, 'step' | 'ackDifferentGrade' | 'ackResponsibility' | 'ackFinal'>): boolean {
  return state.step === 3 && state.ackDifferentGrade && state.ackResponsibility && state.ackFinal;
}

export interface GradeMismatchConfirmDialogProps {
  open: boolean;
  itemType: 'course' | 'package';
  itemTitle: string;
  studentGrade: CanonicalGrade;
  targetGrade: CanonicalGrade;
  pricePiastres: number;
  lang: Lang;
  busy?: boolean;
  /** Optional initial step override used by SSR unit tests to verify step 2/3 rendering. */
  initialStep?: 1 | 2 | 3;
  onCancel: () => void;
  onConfirm: () => void;
  onBrowseOwnGrade?: () => void;
}

/**
 * Unmounts its inner state whenever `open` is false so re-opening ALWAYS starts
 * synchronously at Step 1 with all checkboxes cleared (zero stale first-paint frame).
 */
export function GradeMismatchConfirmDialog(
  props: GradeMismatchConfirmDialogProps,
): JSX.Element | null {
  if (!props.open) return null;
  return <GradeMismatchConfirmDialogContent {...props} />;
}

export function GradeMismatchConfirmDialogContent({
  open,
  itemType,
  itemTitle,
  studentGrade,
  targetGrade,
  pricePiastres,
  lang,
  busy = false,
  initialStep = 1,
  onCancel,
  onConfirm,
  onBrowseOwnGrade,
}: GradeMismatchConfirmDialogProps): JSX.Element {
  const ar = lang === 'ar';
  const [state, setState] = useState<GradeMismatchGateState>(() => ({
    ...INITIAL_GRADE_MISMATCH_STATE,
    step: initialStep,
  }));
  const stepFocusRef = useRef<HTMLParagraphElement>(null);
  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    stepFocusRef.current?.focus();
  }, [state.step]);

  const itemAr = itemType === 'package' ? 'الباقة' : 'الكورس';
  const itemThisAr = itemType === 'package' ? 'هذه الباقة' : 'هذا الكورس';
  const itemThisEn = itemType === 'package' ? 'this package' : 'this course';
  const studentFull = gradeFullLabel(studentGrade, lang);
  const targetFull = gradeFullLabel(targetGrade, lang);
  const studentShort = gradeLabel(studentGrade, lang);
  const targetShort = gradeLabel(targetGrade, lang);
  const priceLabel = pricePiastres === 0 ? (ar ? 'مجاني' : 'Free') : formatEgp(pricePiastres, lang);

  const stepTitle =
    state.step === 1
      ? ar
        ? `تحذير ١ من ٣: ${itemThisAr} ليس لسنتك الدراسية!`
        : `Warning 1 of 3: ${itemThisEn} is not for your grade!`
      : state.step === 2
        ? ar
          ? `تأكيد ٢ من ٣: إقرار اختلاف الصف الدراسي`
          : `Confirmation 2 of 3: Acknowledge grade mismatch`
        : ar
          ? `التأكيد النهائي ٣ من ٣: قبل خصم المبلغ`
          : `Final confirmation 3 of 3: Before charging`;

  const stepLabels = ar
    ? ['١. تحذير', '٢. إقرار', '٣. تأكيد']
    : ['1. Warn', '2. Confirm', '3. Final'];

  const neutralBtnClass =
    'inline-flex min-h-[44px] flex-1 items-center justify-center rounded-control border border-border-strong bg-surface px-4 py-2 text-sm font-bold text-ink transition-colors hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <Dialog open={open} title={stepTitle} onClose={busy ? () => undefined : onCancel} size="md">
      <div data-testid="grade-mismatch-dialog" data-step={state.step} className="space-y-4 text-start">
        <span className="sr-only" role="status" aria-live="polite">
          {stepTitle}
        </span>

        {/* Progress bar */}
        <ol
          aria-label={ar ? 'خطوات التحقق من الصف الدراسي' : 'Grade mismatch verification steps'}
          className="grid grid-cols-3 gap-2"
        >
          {stepLabels.map((label, idx) => {
            const stepNum = (idx + 1) as 1 | 2 | 3;
            const active = state.step === stepNum;
            const done = state.step > stepNum;
            return (
              <li
                key={label}
                aria-current={active ? 'step' : undefined}
                className={`flex min-h-[34px] items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1.5 text-center text-[11px] font-extrabold sm:text-xs ${
                  active
                    ? 'border-error-fg bg-error-bg text-error-fg'
                    : done
                      ? 'border-success-fg/50 bg-success-bg text-success-fg'
                      : 'border-border bg-field text-muted'
                }`}
              >
                {done ? <IconCheck size={12} /> : null}
                <span>{label}</span>
              </li>
            );
          })}
        </ol>

        {/* Step 1: Side-by-side comparison & safe back button */}
        {state.step === 1 ? (
          <div className="space-y-4">
            <div className="rounded-xl border-2 border-error-fg/60 bg-error-bg p-3.5 text-sm leading-relaxed text-ink">
              <p
                ref={stepFocusRef}
                tabIndex={-1}
                className="flex items-center gap-2 font-extrabold text-error-fg outline-none"
              >
                <IconAlert size={18} className="shrink-0" />
                <span>
                  {ar
                    ? `انتبه! ده مش صفك الدراسي — أنت في ${studentShort} و${itemThisAr} لـ ${targetShort}.`
                    : `Hold on! This is not your grade — you are in ${studentShort} and ${itemThisEn} is for ${targetShort}.`}
                </span>
              </p>
              <p className="mt-1.5 text-xs text-ink/90 sm:text-sm">
                {ar
                  ? `تأكد تمامًا أنك لا تشتري ${itemAr} بالخطأ. محتوى ${itemThisAr} مصمّم لطلاب ${targetFull} فقط.`
                  : `Please make sure you are not buying ${itemThisEn} by mistake. Its content is made for ${targetFull} students only.`}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border-strong bg-field p-3">
                <p className="text-[11px] font-bold text-muted">
                  {ar ? 'صفك الدراسي المسجّل' : 'Your registered grade'}
                </p>
                <p className="mt-1 text-base font-extrabold text-ink">{studentFull}</p>
              </div>
              <div className="rounded-xl border-2 border-error-fg/55 bg-error-bg/70 p-3">
                <p className="text-[11px] font-bold text-error-fg">
                  {ar ? `صف ${itemThisAr}` : `Grade of ${itemThisEn}`}
                </p>
                <p className="mt-1 text-base font-extrabold text-error-fg">{targetFull}</p>
              </div>
            </div>

            <p className="text-xs font-semibold text-muted">{itemTitle}</p>

            <div className="flex flex-col gap-2 pt-2">
              <Button
                type="button"
                variant="primary"
                className="w-full"
                data-testid="grade-mismatch-safe-back"
                onClick={onBrowseOwnGrade ?? onCancel}
              >
                <span>
                  {ar
                    ? `رجوع — تصفّح كورسات ${studentShort}`
                    : `Go back — browse ${studentShort}`}
                </span>
                <IconArrowEnd size={16} />
              </Button>
              <button
                type="button"
                data-testid="grade-mismatch-step1-next"
                className={neutralBtnClass}
                onClick={() => setState((prev) => ({ ...prev, step: 2 }))}
              >
                {ar
                  ? 'أعلم أنه ليس صفي — متابعة (١ من ٣)'
                  : 'I know it is not my grade — continue (1/3)'}
              </button>
            </div>
          </div>
        ) : null}

        {/* Step 2: Two mandatory acknowledgements */}
        {state.step === 2 ? (
          <div className="space-y-4">
            <div className="rounded-xl border-2 border-error-fg/60 bg-error-bg p-3.5 text-xs leading-relaxed text-ink sm:text-sm">
              <p
                ref={stepFocusRef}
                tabIndex={-1}
                className="font-extrabold text-error-fg outline-none"
              >
                {ar
                  ? `تذكير للمرة الثانية: ${itemThisAr} خاص بـ ${targetFull} وليس بـ ${studentFull}!`
                  : `Second reminder: ${itemThisEn} is for ${targetFull}, NOT ${studentFull}!`}
              </p>
              <p className="mt-1 text-ink/90">
                {ar
                  ? 'المبلغ سيُخصم من محفظتك فور التأكيد النهائي. اقرأ الإقرارين التاليين وحددهما للمتابعة:'
                  : 'Your wallet will be charged immediately after final confirmation. Check both acknowledgements to continue:'}
              </p>
            </div>

            <div className="space-y-2.5">
              <label className="flex min-h-[48px] cursor-pointer items-start gap-2.5 rounded-xl border border-border-strong bg-field p-3 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  data-testid="grade-mismatch-ack-different"
                  checked={state.ackDifferentGrade}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, ackDifferentGrade: e.target.checked }))
                  }
                  className="mt-1 h-4 w-4 shrink-0 accent-primary"
                />
                <span>
                  {ar
                    ? `أؤكد أنني أعلم أن ${itemThisAr} خاص بـ ${targetFull} وليس بـ ${studentFull} (ليس سنتي الدراسية).`
                    : `I understand ${itemThisEn} is for ${targetFull} and NOT ${studentFull}.`}
                </span>
              </label>

              <label className="flex min-h-[48px] cursor-pointer items-start gap-2.5 rounded-xl border border-border-strong bg-field p-3 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  data-testid="grade-mismatch-ack-responsibility"
                  checked={state.ackResponsibility}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, ackResponsibility: e.target.checked }))
                  }
                  className="mt-1 h-4 w-4 shrink-0 accent-primary"
                />
                <span>
                  {ar
                    ? `أتحمل كامل مسؤولية شراء ${itemAr} لصف دراسي مختلف عن صفي المسجّل.`
                    : `I take full responsibility for purchasing content for a different grade than my registered grade.`}
                </span>
              </label>
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <Button
                type="button"
                variant="primary"
                className="w-full"
                data-testid="grade-mismatch-step2-next"
                disabled={!canAdvanceStep2(state)}
                onClick={() => setState((prev) => ({ ...prev, step: 3 }))}
              >
                {ar ? 'متابعة للتأكيد الأخير (٢ من ٣)' : 'Continue to final confirmation (2/3)'}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={neutralBtnClass}
                  onClick={() => setState((prev) => ({ ...prev, step: 1 }))}
                >
                  {ar ? 'رجوع' : 'Back'}
                </button>
                <button
                  type="button"
                  className={neutralBtnClass}
                  onClick={onCancel}
                >
                  {ar ? 'إلغاء الشراء' : 'Cancel'}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Step 3: Final explicit confirmation before debit */}
        {state.step === 3 ? (
          <div className="space-y-4">
            <div className="rounded-xl border-2 border-error-fg bg-error-bg p-3.5 text-sm leading-relaxed text-ink">
              <p
                ref={stepFocusRef}
                tabIndex={-1}
                className="font-extrabold text-error-fg outline-none"
              >
                {ar
                  ? `التحذير الأخير: أنت في ${studentShort} وتشتري ${itemAr} ${targetShort}!`
                  : `Final warning: You are in ${studentShort} and buying a ${targetShort} ${itemType}!`}
              </p>
              <dl className="mt-3 divide-y divide-error-fg/20 rounded-lg border border-error-fg/30 bg-surface px-3 text-xs sm:text-sm">
                <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <dt className="shrink-0 text-muted">{ar ? itemAr : 'Item'}</dt>
                  <dd className="truncate font-bold text-ink">{itemTitle}</dd>
                </div>
                <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <dt className="shrink-0 text-muted">{ar ? 'صفك مقابل صف المحتوى' : 'Your grade vs item grade'}</dt>
                  <dd className="flex flex-wrap items-center gap-1.5 font-extrabold text-error-fg">
                    <span className="whitespace-nowrap">{studentShort}</span>
                    <span aria-hidden="true">{ar ? '←' : '→'}</span>
                    <span className="whitespace-nowrap">{targetShort}</span>
                  </dd>
                </div>
                <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <dt className="shrink-0 text-muted">{ar ? 'المبلغ الذي سيُخصم' : 'Amount to charge'}</dt>
                  <dd className="font-extrabold tabular-nums text-ink">{priceLabel}</dd>
                </div>
              </dl>
            </div>

            <label className="flex min-h-[48px] cursor-pointer items-start gap-2.5 rounded-xl border-2 border-error-fg/50 bg-field p-3 text-sm font-bold text-ink">
              <input
                type="checkbox"
                data-testid="grade-mismatch-ack-final"
                checked={state.ackFinal}
                onChange={(e) => setState((prev) => ({ ...prev, ackFinal: e.target.checked }))}
                className="mt-1 h-4 w-4 shrink-0 accent-primary"
              />
              <span>
                {ar
                  ? `نعم، أؤكد نهائيًا رغبتي في شراء ${itemThisAr} (${targetFull}) رغم أنني في (${studentFull}).`
                  : `Yes, I firmly confirm I want to buy ${itemThisEn} (${targetFull}) even though I am in (${studentFull}).`}
              </span>
            </label>

            <div className="flex flex-col gap-2 pt-2">
              <Button
                type="button"
                variant="primary"
                className="w-full"
                data-testid="grade-mismatch-final-confirm"
                disabled={busy || !canSubmitStep3(state)}
                onClick={onConfirm}
              >
                {busy
                  ? ar
                    ? 'جاري إتمام الشراء…'
                    : 'Completing purchase…'
                  : ar
                    ? 'تأكيد الشراء النهائي وخصم المبلغ (٣ من ٣)'
                    : 'Confirm final purchase and charge (3/3)'}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className={neutralBtnClass}
                  onClick={() => setState((prev) => ({ ...prev, step: 2, ackFinal: false }))}
                >
                  {ar ? 'رجوع' : 'Back'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={neutralBtnClass}
                  onClick={onCancel}
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
