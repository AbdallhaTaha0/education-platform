import { useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { IconTrash, IconUpload } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { completeMedia, registerMedia, syncLessonMedia, removeLessonVideo } from '../api/client';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { isSupportedVideoMime } from '../types/models';
import { businessState } from '../../../components/ui/AdminNavigation';
import { ProgressBar } from '../../../components/ui/ProgressBar';
import { uploadVideo } from '../api/upload';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';

function mimeFor(file: File): string {
  if (file.type === 'video/quicktime' || file.name.toLowerCase().endsWith('.mov')) {
    return 'video/quicktime';
  }
  return file.type;
}

interface VideoProbeResult {
  durationSeconds: number | null;
  playable: 'ok' | 'unplayable' | 'unknown';
  width: number;
  height: number;
}

async function probeVideoFile(file: File): Promise<VideoProbeResult> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return { durationSeconds: null, playable: 'unknown', width: 0, height: 0 };
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<VideoProbeResult>((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      const finish = (result: VideoProbeResult) => {
        clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute('src');
        video.load();
        resolve(result);
      };
      const timer = setTimeout(
        () => finish({ durationSeconds: null, playable: 'unknown', width: 0, height: 0 }),
        5000,
      );
      video.onloadedmetadata = () => {
        const dur = video.duration;
        const durationSeconds = Number.isFinite(dur) && dur > 0 ? Math.round(dur) : null;
        const width = video.videoWidth || 0;
        const height = video.videoHeight || 0;
        const hasVideoTrack = width > 0 && height > 0;
        finish({
          durationSeconds,
          playable: hasVideoTrack ? 'ok' : 'unplayable',
          width,
          height,
        });
      };
      video.onerror = () =>
        finish({ durationSeconds: null, playable: 'unplayable', width: 0, height: 0 });
      video.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Real-file upload flow: no dummy fallback; completion only after 2xx PUT. */
export function MediaUploader({
  lessonId,
  mediaStatus,
  isFreePreview = false,
  onChanged,
  blockedReason,
  canReplace = false,
}: {
  lessonId: string;
  mediaStatus: string | null;
  isFreePreview?: boolean;
  onChanged: () => Promise<void>;
  blockedReason?: string;
  canReplace?: boolean;
}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const fileRef = useRef<HTMLInputElement>(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [phase, setPhase] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [probe, setProbe] = useState<VideoProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const syncInFlight = useRef(false);
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  }, [onChanged]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(isFreePreview);
  useEffect(() => {
    setPreviewEnabled(isFreePreview);
  }, [isFreePreview, lessonId]);
  const [previewBusy, setPreviewBusy] = useState(false);

  async function toggleFreePreview(): Promise<void> {
    if (previewBusy) return;
    setPreviewBusy(true);
    setError(null);
    try {
      const next = !previewEnabled;
      await apiFetch(`/admin/ops/lessons/${encodeURIComponent(lessonId)}/preview`, {
        method: 'PATCH',
        retryOnAuth: true,
        body: { isFreePreview: next },
      });
      setPreviewEnabled(next);
      await changed.current();
    } catch {
      setError('SERVICE_ERROR');
    } finally {
      setPreviewBusy(false);
    }
  }

  async function remove(): Promise<void> {
    if (busy || syncInFlight.current || !canReplace) return;
    setBusy(true);
    setError(null);
    try {
      await removeLessonVideo(lessonId);
      setPhase(null);
      setConfirmRemove(false);
      if (fileRef.current) fileRef.current.value = '';
      setSelectedFileName('');
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  useUnsavedChanges(
    busy,
    ar
      ? 'الفيديو بيتحمل دلوقتي. لو سبت الدرس الرفع هيقف. متأكد إنك عايز تخرج؟'
      : 'Video upload is in progress. Leaving this lesson will stop the upload. Continue?',
  );
  const operation = useRef<AbortController | null>(null);
  const lastMediaStatus = useRef(mediaStatus);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (lastMediaStatus.current === mediaStatus) return;
    lastMediaStatus.current = mediaStatus;
    if (phase !== 'syncing') return;
    if (mediaStatus === 'READY') setPhase('ready');
    else if (mediaStatus === 'FAILED' || mediaStatus === 'DELETION_FAILED') setPhase('failed');
  }, [mediaStatus, phase]);

  useEffect(() => {
    if (
      busy ||
      phase === 'ready' ||
      phase === 'failed' ||
      (phase !== 'syncing' && mediaStatus !== 'PROCESSING' && mediaStatus !== 'UPLOADED')
    ) {
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const schedule = (delay: number) => {
      if (live) timer = setTimeout(() => void poll(), delay);
    };
    async function poll(): Promise<void> {
      if (!live) return;
      if (document.hidden || syncInFlight.current) {
        schedule(3000);
        return;
      }
      syncInFlight.current = true;
      setChecking(true);
      try {
        const status = await syncLessonMedia(lessonId);
        if (!live) return;
        failures = 0;
        setError(null);
        if (status === 'READY' || status === 'FAILED' || status === 'DELETION_FAILED') {
          setPhase(status === 'READY' ? 'ready' : 'failed');
          await changed.current();
          return;
        }
        setPhase('syncing');
      } catch (err) {
        if (!live) return;
        failures += 1;
        setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
        if (err instanceof ApiError && [401, 403, 404].includes(err.status)) return;
      } finally {
        syncInFlight.current = false;
        if (live) setChecking(false);
      }
      schedule(failures ? Math.min(3000 * 2 ** failures, 30000) : 3000);
    }
    schedule(0);
    return () => {
      live = false;
      clearTimeout(timer);
      setChecking(false);
    };
  }, [lessonId, mediaStatus, phase, busy]);

  function selectedFile(): File | null {
    return fileRef.current?.files?.[0] ?? null;
  }

  async function onFileSelected(file: File | null): Promise<void> {
    setError(null);
    setProbe(null);
    setSelectedFileName(file?.name ?? '');
    if (!file) return;
    if (!isSupportedVideoMime(mimeFor(file))) {
      setError('VALIDATION_ERROR');
      return;
    }
    setProbing(true);
    try {
      const result = await probeVideoFile(file);
      setProbe(result);
    } finally {
      setProbing(false);
    }
  }

  async function run(): Promise<void> {
    if (busy || blockedReason) return;
    const file = selectedFile();
    if (file === null) {
      setError('VALIDATION_ERROR');
      return;
    }
    const mime = mimeFor(file);
    if (!isSupportedVideoMime(mime)) {
      setError('VALIDATION_ERROR');
      return;
    }
    setBusy(true);
    setError(null);
    setProgress(undefined);
    const controller = new AbortController();
    operation.current = controller;
    try {
      const probePromise = probe ? Promise.resolve(probe) : probeVideoFile(file);
      setPhase('registering');
      const { uploadUrl } = await registerMedia(lessonId, {
        contentType: mime,
        title: file.name.slice(0, 120),
      });
      if (controller.signal.aborted) return;
      setPhase('uploading');
      setProgress(0);
      await uploadVideo(uploadUrl, file, mime, setProgress, controller.signal);
      setProgress(100);
      setPhase('completing');
      await completeMedia(lessonId, (await probePromise).durationSeconds);
      if (controller.signal.aborted) return;
      setPhase('ready');
      setProbe(null);
      await onChanged();
    } catch (err) {
      if (controller.signal.aborted) return;
      setPhase('failed');
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function sync(): Promise<void> {
    if (busy || syncInFlight.current) return;
    syncInFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const status = await syncLessonMedia(lessonId);
      if (status === 'READY') setPhase('ready');
      else if (status === 'FAILED' || status === 'DELETION_FAILED') setPhase('failed');
      else if (status === 'PROCESSING' || status === 'UPLOADED') setPhase('syncing');
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      syncInFlight.current = false;
      setBusy(false);
    }
  }

  const registrationBlocked = mediaStatus !== null && mediaStatus !== 'UPLOAD_PENDING';
  const registrationReason =
    blockedReason ||
    (busy
      ? ar
        ? 'استنّى لحد ما الطلب الحالي يخلص، وبعدين جرّب تاني.'
        : 'Wait for the current request to finish, then try again.'
      : registrationBlocked
        ? canReplace
          ? ar
            ? 'الدرس ده فيه فيديو بالفعل. اضغط «إزالة / استبدال الفيديو» الأول.'
            : 'This lesson already has a video. Use Remove / replace video first.'
          : ar
            ? 'الدرس ده فيه فيديو بالفعل. افتح مسودة تعديل الكورس عشان تقدر تستبدله.'
            : 'This lesson already has a video. Open a course editing draft to replace it.'
        : undefined);

  return (
    <div
      className="mt-3 flex flex-col gap-3 rounded-xl border border-border bg-surface p-3.5 sm:flex-row sm:flex-wrap sm:items-end [&>div]:min-w-0 [&>div]:max-w-full"
      data-testid={`uploader-${lessonId}`}
    >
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
          onChange={(e) => void onFileSelected(e.target.files?.[0] ?? null)}
          className="sr-only"
        />
        <div className="flex min-h-[44px] w-full flex-col gap-1.5 rounded-xl border border-dashed border-border-strong bg-field px-3 py-2 sm:flex-row sm:items-center sm:gap-3">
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
            onClick={() => void toggleFreePreview()}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                previewEnabled ? 'bg-success-fg' : 'bg-muted/60'
              }`}
              aria-hidden="true"
            />
            <span>
              {previewEnabled
                ? ar
                  ? 'معاينة مجانية: مفعّلة'
                  : 'Free preview: ON'
                : ar
                  ? 'تفعيل كمعاينة مجانية'
                  : 'Set as free preview'}
            </span>
          </Button>
        ) : null}
        <Button
          variant="admin"
          size="sm"
          className="w-full sm:w-auto"
          disabled={busy || !!blockedReason || registrationBlocked}
          disabledReason={registrationReason}
          onClick={() => void run()}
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
            onClick={() => setConfirmRemove(true)}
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
          onClick={() => void sync()}
        >
          {t.actionSync}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmRemove}
        title={ar ? 'إزالة فيديو المسودة' : 'Remove draft video'}
        body={
          ar
            ? 'فيديو النسخة المنشورة هيفضل شغّال للطلاب. لازم ترفع فيديو بديل ويكون جاهز قبل ما تنشر المسودة، والفيديوهات القديمة غير المستخدمة هتتحذف بأمان.'
            : 'The published video stays available. Upload a ready replacement before publishing this draft. Unused old videos will be cleaned up safely.'
        }
        confirmLabel={ar ? 'إزالة من المسودة' : 'Remove from draft'}
        cancelLabel={t.actionCancel}
        onConfirm={() => void remove()}
        onCancel={() => {
          if (!busy) setConfirmRemove(false);
        }}
      />

      {phase !== null ? (
        <span role="status" aria-live="polite" className="basis-full text-sm font-semibold tabular-nums text-muted">
          {({
            registering: ar ? 'جاري تسجيل الفيديو…' : 'Registering video',
            uploading: ar ? 'جاري رفع الفيديو…' : 'Uploading video',
            completing: ar ? 'جاري تأكيد الرفع…' : 'Confirming upload',
            syncing: ar
              ? 'الرفع خلص؛ جاري فحص وتجهيز الفيديو…'
              : 'Upload complete; checking the video.',
            ready: ar ? 'الفيديو جاهز' : 'Video ready',
            failed: ar ? 'فشل الرفع أو التجهيز' : 'Upload or processing failed',
          } as Record<string, string>)[phase] ?? (ar ? 'جاري تحديث حالة الفيديو' : 'Updating video')}
          {phase === 'uploading' && progress !== undefined ? ` ${progress}%` : ''}
          {mediaStatus !== null ? ` (${businessState(mediaStatus, ar)})` : ''}
        </span>
      ) : mediaStatus !== 'READY' ? (
        <span className="basis-full text-xs text-muted">
          {t.mediaStatusLabel}: ({mediaStatus ? businessState(mediaStatus, ar) : '—'})
        </span>
      ) : null}

      {phase && phase !== 'failed' ? (
        <ProgressBar
          value={phase === 'uploading' ? progress : phase === 'ready' ? 100 : undefined}
          label={
            phase === 'uploading'
              ? ar
                ? 'تقدم رفع الفيديو'
                : 'Video upload progress'
              : ar
                ? 'تجهيز الفيديو'
                : 'Video preparation'
          }
          className="basis-full"
        />
      ) : null}

      {probing ? (
        <span role="status" className="basis-full text-xs font-semibold text-muted">
          {ar ? 'جاري فحص توافق الفيديو مع المتصفح…' : 'Checking browser video compatibility…'}
        </span>
      ) : probe?.playable === 'unplayable' ? (
        <div className="basis-full" data-testid={`video-codec-warning-${lessonId}`}>
          <Notice kind="error">
            {ar
              ? 'تحذير: المتصفح ما قدرش يشغّل الفيديو ده (غالباً كودك غير مدعوم مثل H.265/HEVC). حوّله لصيغة MP4 (H.264 + AAC) قبل الرفع عشان يشتغل عند كل الطلاب.'
              : 'Warning: This browser could not decode this video (likely an unsupported codec such as H.265/HEVC). Re-encode as MP4 (H.264 + AAC) before uploading so it plays for all students.'}
          </Notice>
        </div>
      ) : probe?.playable === 'ok' ? (
        <span
          role="status"
          data-testid={`video-codec-ok-${lessonId}`}
          className="basis-full text-xs font-semibold tabular-nums text-success-fg"
        >
          {ar
            ? `تم فحص الفيديو: متوافق وجاهز للتشغيل (${probe.width}×${probe.height}${probe.durationSeconds ? ` · ${Math.floor(probe.durationSeconds / 60)}:${String(probe.durationSeconds % 60).padStart(2, '0')}` : ''})`
            : `Video check passed: playable (${probe.width}×${probe.height}${probe.durationSeconds ? ` · ${Math.floor(probe.durationSeconds / 60)}:${String(probe.durationSeconds % 60).padStart(2, '0')}` : ''})`}
        </span>
      ) : null}

      {error !== null ? (
        <div className="basis-full">
          <Notice kind="error">{localizeCode(t, error)}</Notice>
        </div>
      ) : null}
    </div>
  );
}
