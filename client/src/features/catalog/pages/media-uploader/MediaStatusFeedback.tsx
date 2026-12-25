import { localizeCode, type Strings } from '../../../../i18n';
import { businessState } from '../../../../components/ui/AdminNavigation';
import { Notice } from '../../../../components/ui/Notice';
import { ProgressBar } from '../../../../components/ui/ProgressBar';
import type { VideoProbeResult } from './videoProbe';

interface MediaStatusFeedbackProps {
  lessonId: string;
  phase: string | null;
  progress: number | undefined;
  mediaStatus: string | null;
  probing: boolean;
  probe: VideoProbeResult | null;
  error: string | null;
  ar: boolean;
  t: Strings;
}

export function MediaStatusFeedback({
  lessonId,
  phase,
  progress,
  mediaStatus,
  probing,
  probe,
  error,
  ar,
  t,
}: MediaStatusFeedbackProps): JSX.Element {
  const phaseLabels: Record<string, string> = {
    registering: ar ? 'جاري تسجيل الفيديو…' : 'Registering video',
    uploading: ar ? 'جاري رفع الفيديو…' : 'Uploading video',
    completing: ar ? 'جاري تأكيد الرفع…' : 'Confirming upload',
    syncing: ar
      ? 'الرفع خلص؛ جاري فحص وتجهيز الفيديو…'
      : 'Upload complete; checking the video.',
    ready: ar ? 'الفيديو جاهز' : 'Video ready',
    failed: ar ? 'فشل الرفع أو التجهيز' : 'Upload or processing failed',
  };

  return (
    <>
      {phase !== null ? (
        <span
          role="status"
          aria-live="polite"
          className="basis-full text-sm font-semibold tabular-nums text-muted"
        >
          {phaseLabels[phase] ?? (ar ? 'جاري تحديث حالة الفيديو' : 'Updating video')}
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
    </>
  );
}
