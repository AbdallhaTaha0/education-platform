import { useEffect, type RefObject } from 'react';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FormActions } from '../../../components/ui/FormActions';
import { IconCheck, IconExternalLink } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { localizeCode, useLang } from '../../../i18n';
import { proofUrl } from '../api/client';
import type { AdminRechargeRow } from '../types/models';
import { Money } from './Money';
import { RequestStatus } from './RequestStatus';

interface AdminRechargeReviewDialogProps {
  selected: AdminRechargeRow | null;
  decision: 'APPROVE' | 'REJECT';
  verified: boolean;
  reason: string;
  reasonMissing: boolean;
  reasonRef: RefObject<HTMLTextAreaElement>;
  busy: boolean;
  dialogError: string | null;
  dialogDone: string | null;
  nextPending: AdminRechargeRow | undefined;
  channelBadgeLabel: (ch: AdminRechargeRow['channel']) => string;
  onDecisionChange: (decision: 'APPROVE' | 'REJECT') => void;
  onVerifiedChange: (verified: boolean) => void;
  onReasonChange: (reason: string) => void;
  onSubmit: () => void;
  onOpenNext: (row: AdminRechargeRow) => void;
  onClose: () => void;
}

export function AdminRechargeReviewDialog({
  selected,
  decision,
  verified,
  reason,
  reasonMissing,
  reasonRef,
  busy,
  dialogError,
  dialogDone,
  nextPending,
  channelBadgeLabel,
  onDecisionChange,
  onVerifiedChange,
  onReasonChange,
  onSubmit,
  onOpenNext,
  onClose,
}: AdminRechargeReviewDialogProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const isPreviewableImage = selected
    ? /\.(png|jpe?g|webp)$/i.test(selected.proofFilename)
    : false;

  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-label="بحث سريع في الإدارة"], [aria-label="Admin quick search"]')) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const inField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        if (selected.status === 'PENDING' && dialogDone === null && !busy && (decision !== 'APPROVE' || verified)) {
          event.preventDefault();
          onSubmit();
        }
        return;
      }
      if (inField || busy || event.ctrlKey || event.metaKey || event.altKey) return;
      const k = event.key.toLowerCase();
      if (k === 'v' && selected.status === 'PENDING' && dialogDone === null && decision === 'APPROVE') {
        event.preventDefault();
        onVerifiedChange(!verified);
      } else if (k === 'a' && selected.status === 'PENDING' && dialogDone === null) {
        event.preventDefault();
        onDecisionChange('APPROVE');
      } else if (k === 'r' && selected.status === 'PENDING' && dialogDone === null) {
        event.preventDefault();
        onDecisionChange('REJECT');
      } else if (k === 'n' && dialogDone !== null && nextPending) {
        event.preventDefault();
        onOpenNext(nextPending);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected, decision, verified, busy, dialogDone, nextPending, onDecisionChange, onVerifiedChange, onSubmit, onOpenNext]);

  return (
    <Dialog open={selected !== null} title={t.reviewTitle} size="xl" onClose={onClose}>
      {selected !== null ? (
        <div className="text-start">
          <div className={`grid gap-4 ${isPreviewableImage ? 'sm:grid-cols-2' : ''}`}>
            <div className="space-y-3">
              <div className="rounded-xl border border-admin-border bg-admin-surface p-3.5">
                <p className="text-xl font-extrabold tabular-nums text-ink">
                  <Money piastres={selected.amountPiastres} />
                </p>
                <p className="mt-0.5 text-sm font-semibold text-muted">
                  {selected.senderName} · {channelBadgeLabel(selected.channel)}
                </p>
                <p className="mt-1 break-all font-mono text-xs tabular-nums text-admin" dir="ltr">
                  {selected.referenceNorm}
                </p>
              </div>
              <dl className="divide-y divide-border/70 rounded-xl border border-border bg-field/40 px-3.5 text-xs tabular-nums sm:text-sm">
                <div className="py-2">
                  <dt className="text-muted">{ar ? 'تاريخ التحويل' : 'Transfer date'}</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {new Date(selected.transferDate).toLocaleString(ar ? 'ar-EG' : 'en-GB', {
                      timeZone: 'Africa/Cairo',
                    })}
                  </dd>
                </div>
                <div className="py-2">
                  <dt className="text-muted">{ar ? 'رقم الطلب' : 'Request reference'}</dt>
                  <dd dir="ltr" className="mt-0.5 break-all font-mono text-xs text-ink">
                    {selected.id}
                  </dd>
                </div>
                <div className="py-2">
                  <dt className="text-muted">{ar ? 'حجم ملف الإيصال' : 'Proof size'}</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {Math.ceil(selected.proofSize / 1024)} KB
                  </dd>
                </div>
              </dl>
              <a
                className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 break-all text-sm font-bold text-admin underline underline-offset-4"
                href={proofUrl(selected.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="min-w-0 break-all">
                  {t.proofOpen} ({selected.proofFilename})
                </span>
                <IconExternalLink size={15} />
              </a>
            </div>
            {isPreviewableImage ? (
              <div className="flex items-center justify-center rounded-xl border border-border bg-field p-2">
                <img
                  src={proofUrl(selected.id)}
                  alt={
                    ar
                      ? 'صورة الإيصال المرفوعة؛ اتأكد من وصول التحويل فعليًا قبل الموافقة'
                      : 'Submitted transfer proof; verify receipt independently'
                  }
                  className="max-h-72 w-full rounded-lg object-contain"
                />
              </div>
            ) : null}
          </div>

          {dialogDone !== null ? (
            <div className="mt-4">
              <Notice kind="success">
                {dialogDone === 'APPROVE' ? t.reviewApproved : t.reviewRejected}
              </Notice>
            </div>
          ) : null}
          {dialogError !== null ? (
            <div className="mt-4">
              <Notice kind="error">{localizeCode(t, dialogError)}</Notice>
            </div>
          ) : null}
          {selected.status !== 'PENDING' ? (
            <div className="mt-4 space-y-2 rounded-xl border border-border bg-field/50 p-3.5">
              <RequestStatus status={selected.status} />
              <p className="text-sm text-muted">
                {ar
                  ? 'الطلب ده اتراجع بالفعل. القرار محفوظ وما ينفعش يتغيّر.'
                  : 'This request has already been reviewed. Its decision is saved and cannot be changed.'}
              </p>
            </div>
          ) : null}
          {selected.status === 'PENDING' && dialogDone === null ? (
            <div className="mt-4 border-t border-border/70 pt-4">
              <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={t.reviewDecision}>
                <label
                  className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-control border px-3.5 py-2 text-sm font-bold transition-colors ${
                    decision === 'APPROVE'
                      ? 'border-admin bg-admin-selected text-admin'
                      : 'border-border bg-field text-ink'
                  }`}
                >
                  <input
                    type="radio"
                    name="decision"
                    checked={decision === 'APPROVE'}
                    onChange={() => onDecisionChange('APPROVE')}
                  />
                  <span>{t.approveAction}</span>
                </label>
                <label
                  className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-control border px-3.5 py-2 text-sm font-bold transition-colors ${
                    decision === 'REJECT'
                      ? 'border-error-fg bg-error-bg text-error-fg'
                      : 'border-border bg-field text-ink'
                  }`}
                >
                  <input
                    type="radio"
                    name="decision"
                    checked={decision === 'REJECT'}
                    onChange={() => onDecisionChange('REJECT')}
                  />
                  <span>{t.rejectAction}</span>
                </label>
              </div>
              {decision === 'REJECT' ? (
                <Field id="review-reason" label={t.rejectReason} className="mt-3">
                  <textarea
                    id="review-reason"
                    ref={reasonRef}
                    aria-invalid={reasonMissing || undefined}
                    aria-describedby={reasonMissing ? 'review-reason-error' : undefined}
                    rows={3}
                    value={reason}
                    onChange={(e) => onReasonChange(e.target.value)}
                    className={textInputClassName(reasonMissing)}
                  />
                  {reasonMissing ? (
                    <p id="review-reason-error" role="alert" className="mt-2 text-sm font-semibold text-error-fg">
                      {ar
                        ? 'اكتب سبب الرفض الأول قبل ما تأكد القرار.'
                        : 'Enter a rejection reason before confirming the decision.'}
                    </p>
                  ) : null}
                </Field>
              ) : null}
              {decision === 'APPROVE' ? (
                <label className="mt-3 flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-control border border-admin-border/70 bg-admin-surface p-3">
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => onVerifiedChange(e.target.checked)}
                    className="mt-1 h-4 w-4"
                  />
                  <span className="text-sm font-semibold text-ink">{t.receiptVerified}</span>
                </label>
              ) : null}
              <p className="mt-2 text-xs text-muted sm:text-sm">
                {decision === 'APPROVE' ? t.approveEffect : t.rejectEffect}
              </p>
            </div>
          ) : null}
          <FormActions className="mt-4">
            {selected.status === 'PENDING' && dialogDone === null ? (
              <Button
                variant={decision === 'REJECT' ? 'danger' : 'admin'}
                onClick={onSubmit}
                disabled={busy || dialogDone !== null || (decision === 'APPROVE' && !verified)}
                disabledReason={
                  busy
                    ? undefined
                    : dialogDone !== null
                      ? {
                          ar: 'الطلب ده اتنفّذ خلاص. اقفل النافذة دي.',
                          en: 'This request has been processed. Close this dialog to view the result.',
                        }
                      : {
                          ar: 'اتأكد الأول إن التحويل وصلك وعلّم على مربع التأكيد قبل الموافقة.',
                          en: 'Verify the transfer was received and check the confirmation box before approving.',
                        }
                }
              >
                <IconCheck size={16} />
                <span>{t.confirmReview}</span>
              </Button>
            ) : null}
            {dialogDone !== null && nextPending ? (
              <Button variant="admin" onClick={() => onOpenNext(nextPending)}>
                <span>{ar ? 'الطلب المعلّق التالي' : 'Next pending request'}</span>
              </Button>
            ) : null}
            <Button variant="secondary" onClick={onClose}>
              {t.close}
            </Button>
          </FormActions>
          <p className="mt-2 hidden items-center gap-2 text-[11px] font-semibold text-muted sm:flex">
            <span>{ar ? 'اختصارات:' : 'Shortcuts:'}</span>
            <kbd className="rounded border border-border-strong bg-surface px-1 font-mono">V</kbd>
            <span>{ar ? 'تأكيد' : 'Verify'}</span>
            <kbd className="rounded border border-border-strong bg-surface px-1 font-mono">A</kbd>
            <span>{ar ? 'موافقة' : 'Approve'}</span>
            <kbd className="rounded border border-border-strong bg-surface px-1 font-mono">R</kbd>
            <span>{ar ? 'رفض' : 'Reject'}</span>
            <kbd className="rounded border border-border-strong bg-surface px-1 font-mono">Ctrl+Enter</kbd>
            <span>{ar ? 'حفظ' : 'Submit'}</span>
            <kbd className="rounded border border-border-strong bg-surface px-1 font-mono">N</kbd>
            <span>{ar ? 'التالي' : 'Next'}</span>
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}
