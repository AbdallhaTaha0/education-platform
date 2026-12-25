import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { IconCheck, IconUpload } from '../../../components/ui/Icons';
import { ProgressBar } from '../../../components/ui/ProgressBar';
import type { UploadStage } from './rechargeHelpers';

interface RechargeProofStepProps {
  file: File | null;
  previewUrl: string | null;
  fileError: string | null;
  uploadStage: UploadStage;
  ar: boolean;
  onPickFile: (picked: File | null) => void;
  onRemoveFile: () => void;
}

export function RechargeProofStep({
  file,
  previewUrl,
  fileError,
  uploadStage,
  ar,
  onPickFile,
  onRemoveFile,
}: RechargeProofStepProps): JSX.Element {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const pasted = item.getAsFile();
          if (pasted) {
            onPickFile(pasted);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onPickFile]);

  return (
    <section className="space-y-3 border-t border-border pt-6">
      <h2 className="flex items-center gap-2.5 text-base font-extrabold text-ink">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
          3
        </span>
        <span>{ar ? 'إرفاق صورة الإيصال' : 'Attach receipt proof'}</span>
      </h2>

      <Field
        id="rch-proof"
        label={ar ? 'صورة الإيصال *' : 'Receipt proof *'}
        error={fileError ?? undefined}
        className="!mb-0"
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const dropped = e.dataTransfer.files?.[0] ?? null;
            if (dropped) onPickFile(dropped);
          }}
          className={`rounded-xl border border-dashed p-4 transition-colors focus-within:ring-2 ${
            fileError
              ? 'fayq-shake border-error-fg bg-error-bg/20 focus-within:ring-error-fg/25'
              : dragging
                ? 'border-primary bg-selected focus-within:ring-primary/25'
                : 'border-border-strong bg-field hover:border-primary/70 focus-within:border-primary-strong focus-within:ring-primary/25'
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2.5 text-xs font-semibold text-muted sm:text-sm">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-border bg-surface text-primary-strong">
                <IconUpload size={17} />
              </span>
              <div className="min-w-0">
                <p className="text-ink/90">
                  {ar
                    ? 'أرفق صورة واضحة أو اسحبها هنا أو الصقها (Ctrl+V).'
                    : 'Attach a clear image/PDF, drag & drop here, or paste (Ctrl+V).'}
                </p>
                <p className="mt-0.5 text-xs text-ink/70">
                  <span dir="ltr" className="inline-block font-mono">
                    JPG / PNG / PDF
                  </span>
                  {' · '}
                  {ar ? 'بحد أقصى 5 م.ب' : 'up to 5 MB'}
                </p>
                <p className="mt-1 truncate text-xs text-muted">
                  {file
                    ? file.name
                    : ar
                      ? 'لم يتم اختيار ملف بعد'
                      : 'No file chosen yet'}
                </p>
              </div>
            </div>
            <label
              htmlFor="rch-proof"
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-control border border-border-strong bg-elevated px-4 py-2 text-sm font-bold text-ink transition-colors hover:border-primary-strong hover:text-primary-strong"
            >
              <IconUpload size={15} />
              <span>
                {file
                  ? ar
                    ? 'تغيير الملف'
                    : 'Change file'
                  : ar
                    ? 'اختيار ملف'
                    : 'Choose file'}
              </span>
            </label>
          </div>
          <input
            ref={fileInputRef}
            id="rch-proof"
            aria-describedby={fileError ? 'rch-proof-error' : undefined}
            aria-invalid={fileError ? true : undefined}
            name="proof"
            type="file"
            required
            accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
            onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
        </div>
        {uploadStage !== 'idle' ? (
          <div role="status" className="mt-2.5 space-y-1.5" data-testid="recharge-upload-progress">
            <p className="text-xs font-bold text-primary-strong">
              {uploadStage === 'compressing'
                ? ar
                  ? 'جاري تجهيز وضغط صورة الإيصال…'
                  : 'Optimizing receipt image…'
                : uploadStage === 'encoding'
                  ? ar
                    ? 'جاري تجهيز الملف للرفع…'
                    : 'Preparing receipt for upload…'
                  : ar
                    ? 'جاري إرسال طلب الشحن…'
                    : 'Uploading recharge request…'}
            </p>
            <ProgressBar label={ar ? 'تقدم رفع الإيصال' : 'Receipt upload progress'} />
          </div>
        ) : null}
      </Field>

      {file ? (
        <div
          role="status"
          className="space-y-3 rounded-control border border-success-fg/40 bg-success-bg/70 p-3.5 text-xs font-semibold text-success-fg sm:text-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="flex min-w-0 flex-1 items-start gap-2">
              <IconCheck size={16} className="mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">
                {ar ? 'صورة الإيصال' : 'Selected proof'}: {file.name} ·{' '}
                <span className="tabular-nums">{Math.ceil(file.size / 1024)} KB</span>.{' '}
                {ar
                  ? 'سيُرفق عند إرسال الطلب، ويُضاف الرصيد إلى محفظتك بعد مراجعة الإدارة للتحويل فقط.'
                  : 'Attached when you submit; credit follows admin verification only.'}
              </span>
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="recharge-remove-proof"
              onClick={() => {
                onRemoveFile();
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
            >
              {ar ? 'إزالة الملف' : 'Remove file'}
            </Button>
          </div>
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={ar ? 'معاينة صورة الإيصال' : 'Selected receipt preview'}
              data-testid="recharge-proof-preview"
              className="max-h-60 w-auto rounded-control border border-border bg-surface object-contain"
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
