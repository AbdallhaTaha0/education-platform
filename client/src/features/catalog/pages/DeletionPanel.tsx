import { useEffect, useState } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { IconAlert, IconArrowStart, IconTrash } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { fetchDeletion, requestDeletion, retryDeletion } from '../api/client';
import type { DeletionOperation } from '../types/models';
import { businessState } from '../../../components/ui/AdminNavigation';
import { Dialog } from '../../../components/ui/Dialog';

interface DeletionPanelProps {
  kind: 'courses' | 'sections' | 'lessons';
  targetId: string;
  expectedConfirmation: string;
  entityName?: string;
  onChanged: () => Promise<void>;
}

export function DeletionPanel({
  kind,
  targetId,
  expectedConfirmation,
  entityName,
  onChanged,
}: DeletionPanelProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [dialogOpen, setDialogOpen] = useState(false);
  const [courseConfirmed, setCourseConfirmed] = useState(false);
  const [operation, setOperation] = useState<DeletionOperation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (operation === null || operation.status === 'COMPLETED' || operation.status === 'FAILED') return;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          setOperation(await fetchDeletion(operation.id));
        } catch {
          // Poll failures keep the last truthful state.
        }
      })();
    }, 4000);
    return () => clearTimeout(timer);
  }, [operation]);

  async function request(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const op = await requestDeletion(kind, targetId, expectedConfirmation);
      setOperation(op);
      setDialogOpen(false);
      setCourseConfirmed(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function retry(): Promise<void> {
    if (operation === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      setOperation(await retryDeletion(operation.id));
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  const actionLabel =
    kind === 'courses'
      ? ar
        ? 'حذف الكورس نهائيًا'
        : 'Delete course permanently'
      : kind === 'sections'
        ? ar
          ? 'حذف القسم'
          : 'Delete section'
        : ar
          ? 'حذف الدرس'
          : 'Delete lesson';

  const dialogTitle =
    kind === 'courses'
      ? `${ar ? 'حذف الكورس' : 'Delete course'}: ${entityName ?? expectedConfirmation}`
      : kind === 'sections'
        ? `${ar ? 'حذف القسم' : 'Delete section'}: ${entityName ?? targetId}`
        : `${ar ? 'حذف الدرس' : 'Delete lesson'}: ${entityName ?? targetId}`;

  const warningCopy =
    kind === 'courses'
      ? ar
        ? 'الوصول للكورس هيقف وكل أقسامه ودروسه وفيديوهاته هتتحذف نهائيًا ومش هتقدر ترجعها. السجلات المالية بتفضل محفوظة.'
        : 'Access stops and all sections, lessons and videos in this course are permanently removed. This cannot be undone; financial records remain.'
      : kind === 'sections'
        ? ar
          ? 'القسم ده وكل دروسه وفيديوهاته هتتحذف نهائيًا ومش هتقدر ترجعها.'
          : 'This section and all its lessons and videos will be permanently deleted. This cannot be undone.'
        : ar
          ? 'الدرس ده والفيديو بتاعه هيتحذفوا نهائيًا ومش هتقدر ترجعهم.'
          : 'This lesson and its video will be permanently deleted. This cannot be undone.';

  const requiresCheckbox = kind === 'courses';
  const submitDisabled = busy || (requiresCheckbox && !courseConfirmed);

  const openDialog = (): void => {
    setError(null);
    setCourseConfirmed(false);
    setDialogOpen(true);
  };

  return (
    <div
      className={
        kind === 'lessons'
          ? 'mt-6 border-t border-error-fg/35 pt-4'
          : 'mt-6 rounded-xl border border-error-fg/40 bg-error-bg/15 p-4'
      }
      data-testid={`deletion-${targetId}`}
    >
      {kind !== 'lessons' ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 text-start">
            <p className="inline-flex items-center gap-2 text-sm font-extrabold text-error-fg">
              <IconAlert size={16} />
              <span>{dialogTitle}</span>
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{warningCopy}</p>
          </div>
          <Button
            variant="danger"
            size="sm"
            disabled={busy || operation !== null}
            onClick={openDialog}
            data-testid={`${kind.slice(0, -1)}-delete-open`}
          >
            <IconTrash size={15} />
            <span>{actionLabel}</span>
          </Button>
        </div>
      ) : (
        <Button
          variant="danger"
          size="sm"
          disabled={busy || operation !== null}
          onClick={openDialog}
          data-testid="lesson-delete-open"
        >
          <IconTrash size={15} />
          <span>{actionLabel}</span>
        </Button>
      )}

      {error !== null && !dialogOpen ? <Notice kind="error">{localizeCode(t, error)}</Notice> : null}

      <Dialog
        open={dialogOpen}
        title={dialogTitle}
        onClose={() => {
          if (!busy) setDialogOpen(false);
        }}
      >
        <p className="my-4 text-sm leading-relaxed text-muted">{warningCopy}</p>
        {requiresCheckbox ? (
          <label
            htmlFor={`del-ack-${targetId}`}
            className="mb-4 flex cursor-pointer items-start gap-3 rounded-control border border-error-fg/40 bg-error-bg/20 p-3 text-start text-sm font-semibold text-ink"
          >
            <input
              id={`del-ack-${targetId}`}
              type="checkbox"
              checked={courseConfirmed}
              disabled={busy}
              onChange={(e) => setCourseConfirmed(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-error-fg)]"
            />
            <span>
              {ar
                ? 'أنا متأكد إني عايز أحذف الكورس ده وكل محتواه نهائيًا.'
                : 'I confirm that I want to permanently delete this course and all of its content.'}
            </span>
          </label>
        ) : null}
        {error !== null ? (
          <p role="alert" className="mb-3 text-sm font-semibold text-error-fg">
            {localizeCode(t, error)}
          </p>
        ) : null}
        <FormActions>
          <Button variant="secondary" disabled={busy} onClick={() => setDialogOpen(false)}>
            {t.actionCancel}
          </Button>
          <Button
            variant="danger"
            disabled={submitDisabled}
            disabledReason={
              busy
                ? undefined
                : requiresCheckbox
                  ? {
                      ar: 'علّم على مربع التأكيد الأول عشان يتفعّل زر الحذف النهائي.',
                      en: 'Check the confirmation box first to enable permanent deletion.',
                    }
                  : undefined
            }
            onClick={() => void request()}
            data-testid="deletion-submit"
          >
            <IconTrash size={15} />
            <span>{ar ? 'حذف نهائي' : 'Delete permanently'}</span>
          </Button>
        </FormActions>
      </Dialog>

      {operation !== null ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p role="status" aria-live="polite" className="text-sm font-semibold text-ink">
            {operation.status === 'COMPLETED'
              ? t.deleteCompleted
              : operation.status === 'FAILED'
                ? t.deleteFailed
                : t.deleteProgress}{' '}
            ({businessState(operation.status, ar)})
          </p>
          {operation.status !== 'COMPLETED' ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void retry()}
              data-testid="deletion-retry"
            >
              {t.actionRetry}
            </Button>
          ) : kind === 'courses' ? (
            <a
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-admin no-underline hover:underline"
              href="#/admin/catalog"
              data-testid="deletion-back-to-catalog"
            >
              <IconArrowStart size={16} />
              <span>{ar ? 'العودة إلى الكتالوج' : 'Back to catalog'}</span>
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
