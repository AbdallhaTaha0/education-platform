import { useState } from 'react';
import { useLang } from '../../../../i18n';
import { Button } from '../../../../components/ui/Button';
import { Field } from '../../../../components/ui/Field';
import { IconTrash, IconUpload } from '../../../../components/ui/Icons';

interface MediaControlsBarProps {
  lessonId: string;
  fileRef: React.RefObject<HTMLInputElement>;
  selectedFileName: string;
  mediaStatus: string | null;
  busy: boolean;
  checking: boolean;
  blockedReason?: string;
  registrationBlocked: boolean;
  registrationReason?: string;
  canReplace: boolean;
  previewEnabled: boolean;
  previewBusy: boolean;
  onFileSelected: (file: File | null) => void;
  onToggleFreePreview: () => void;
  onUpload: () => void;
  onRequestRemove: () => void;
  onSync: () => void;
}

export function MediaControlsBar({
  lessonId,
  fileRef,
  selectedFileName,
  mediaStatus,
  busy,
  checking,
  blockedReason,
  registrationBlocked,
  registrationReason,
  canReplace,
  previewEnabled,
  previewBusy,
  onFileSelected,
  onToggleFreePreview,
  onUpload,
  onRequestRemove,
  onSync,
}: MediaControlsBarProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [dragging, setDragging] = useState(false);
  const dropDisabled = busy || !!blockedReason || registrationBlocked;

  return (
    <>
      <Field
        id={`file-${lessonId}`}
        label={t.fieldVideoFile}
        className="!mb-0 w-full min-w-0 sm:min-w-[220px] sm:flex-1"
      >
        <input
          ref={fileRef}
          id={`file-${lessonId}`}
          type="file"
          disabled={busy || !!blockedReason || registrationBlocked}
          aria-describedby={registrationReason ? `video-registration-reason-${lessonId}` : undefined}
          accept="video/mp4,video/webm,video/quicktime,.mov"
          onChange={(e) => onFileSelected(e.target.files?.[0] ?? null)}
          className="sr-only"
        />
        <div
          onDragOver={(e) => {
            if (dropDisabled) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            if (dropDisabled) return;
            e.preventDefault();
            setDragging(false);
            const dropped = e.dataTransfer.files?.[0] ?? null;
            if (dropped) onFileSelected(dropped);
          }}
          className={`flex min-h-[44px] w-full flex-col gap-1.5 rounded-xl border border-dashed px-3 py-2 transition-colors sm:flex-row sm:items-center sm:gap-3 ${
            dragging ? 'border-admin bg-admin-selected' : 'border-border-strong bg-field'
          }`}
        >
          <label
            htmlFor={`file-${lessonId}`}
            className={`inline-flex shrink-0 items-center justify-center rounded-lg border border-border bg-elevated px-3 py-1.5 text-xs font-bold text-ink transition-colors ${
              busy || !!blockedReason || registrationBlocked
                ? 'cursor-not-allowed opacity-60'
                : 'cursor-pointer hover:border-admin-border'
            }`}
          >
            {ar ? 'اختر ملف فيديو' : 'Choose video file'}
          </label>
          <span className="min-w-0 break-words text-xs font-medium text-muted">
            {selectedFileName || (ar ? 'لم يتم اختيار ملف' : 'No file chosen')}
          </span>
        </div>
      </Field>

      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
        {mediaStatus === 'READY' ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-pressed={previewEnabled}
            data-testid={`lesson-preview-toggle-${lessonId}`}
            disabled={previewBusy}
            className={`w-full sm:w-auto ${
              previewEnabled ? '!border-success-fg/60 !bg-success-bg/40 !text-ink' : ''
            }`}
            onClick={onToggleFreePreview}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                previewEnabled ? 'bg-success-fg' : 'bg-muted/60'
              }`}
              aria-hidden="true"
            />
            <span>
              {previewEnabled
                ? ar ? 'معاينة مجانية: مفعّلة' : 'Free preview: ON'
                : ar ? 'تفعيل كمعاينة مجانية' : 'Set as free preview'}
            </span>
          </Button>
        ) : null}
        <Button
          variant="admin"
          size="sm"
          className="w-full sm:w-auto"
          disabled={busy || !!blockedReason || registrationBlocked}
          disabledReason={registrationReason}
          onClick={onUpload}
        >
          <IconUpload size={15} />
          <span>{t.actionRegister}</span>
        </Button>
        {registrationReason ? (
          <span id={`video-registration-reason-${lessonId}`} className="sr-only">
            {registrationReason}
          </span>
        ) : null}
        {mediaStatus && canReplace ? (
          <Button
            variant="secondary"
            size="sm"
            className="w-full sm:w-auto"
            disabled={busy || checking}
            data-testid="remove-draft-video"
            onClick={onRequestRemove}
          >
            <IconTrash size={15} />
            <span>{ar ? 'إزالة / استبدال الفيديو' : 'Remove / replace video'}</span>
          </Button>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          className="w-full sm:w-auto"
          disabled={busy || checking}
          onClick={onSync}
        >
          {t.actionSync}
        </Button>
      </div>
    </>
  );
}
