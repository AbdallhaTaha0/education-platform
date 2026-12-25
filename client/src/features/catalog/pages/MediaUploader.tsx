import { useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '../../../auth';
import { useLang } from '../../../i18n';
import { completeMedia, registerMedia, syncLessonMedia, removeLessonVideo } from '../api/client';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { isSupportedVideoMime } from '../types/models';
import { uploadVideo } from '../api/upload';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';
import { mimeFor, probeVideoFile, type VideoProbeResult } from './media-uploader/videoProbe';
import { useMediaPolling } from './media-uploader/useMediaPolling';
import { MediaControlsBar } from './media-uploader/MediaControlsBar';
import { MediaStatusFeedback } from './media-uploader/MediaStatusFeedback';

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

  useMediaPolling({
    lessonId,
    mediaStatus,
    phase,
    busy,
    syncInFlight,
    changed,
    setPhase,
    setChecking,
    setError,
  });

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
      setProbe(await probeVideoFile(file));
    } finally {
      setProbing(false);
    }
  }

  async function run(): Promise<void> {
    if (busy || blockedReason) return;
    const file = fileRef.current?.files?.[0] ?? null;
    if (file === null || !isSupportedVideoMime(mimeFor(file))) {
      setError('VALIDATION_ERROR');
      return;
    }
    const mime = mimeFor(file);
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
      <MediaControlsBar
        lessonId={lessonId}
        fileRef={fileRef}
        selectedFileName={selectedFileName}
        mediaStatus={mediaStatus}
        busy={busy}
        checking={checking}
        blockedReason={blockedReason}
        registrationBlocked={registrationBlocked}
        registrationReason={registrationReason}
        canReplace={canReplace}
        previewEnabled={previewEnabled}
        previewBusy={previewBusy}
        onFileSelected={(file) => void onFileSelected(file)}
        onToggleFreePreview={() => void toggleFreePreview()}
        onUpload={() => void run()}
        onRequestRemove={() => setConfirmRemove(true)}
        onSync={() => void sync()}
      />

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

      <MediaStatusFeedback
        lessonId={lessonId}
        phase={phase}
        progress={progress}
        mediaStatus={mediaStatus}
        probing={probing}
        probe={probe}
        error={error}
        ar={ar}
        t={t}
      />
    </div>
  );
}
