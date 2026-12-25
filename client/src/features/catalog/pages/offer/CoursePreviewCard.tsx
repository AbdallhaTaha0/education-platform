import { Card } from '../../../../components/ui/Card';
import { IconPlay } from '../../../../components/ui/Icons';

export interface PreviewLessonItem {
  lessonId: string;
  titleAr: string;
  titleEn: string;
  streamUrl: string;
}

interface CoursePreviewCardProps {
  previews: PreviewLessonItem[];
  activeIdx: number;
  previewPlaying: boolean;
  ar: boolean;
  onSelectIdx: (idx: number) => void;
  onPlay: () => void;
}

export function CoursePreviewCard({
  previews,
  activeIdx,
  previewPlaying,
  ar,
  onSelectIdx,
  onPlay,
}: CoursePreviewCardProps): JSX.Element | null {
  const activePreview = previews[activeIdx] ?? previews[0];
  if (!activePreview) return null;

  return (
    <Card
      data-testid="course-free-preview"
      className="rounded-2xl border-primary/40 bg-surface !p-5 text-start sm:!p-6"
    >
      <h2 className="text-base font-extrabold text-ink">
        {ar
          ? `معاينة مجانية: ${activePreview.titleAr}`
          : `Free preview: ${activePreview.titleEn}`}
      </h2>
      <p className="mt-1 text-sm text-muted">
        {previews.length > 1
          ? ar
            ? 'شاهد الدروس المتاحة مجانًا للتعرّف على أسلوب الشرح قبل الاشتراك.'
            : 'Watch the available free lessons to experience the teaching style before enrolling.'
          : ar
            ? 'شاهد الدرس الأول مجانًا للتعرّف على أسلوب الشرح قبل الاشتراك.'
            : 'Watch the first lesson free to experience the teaching style before enrolling.'}
      </p>
      {previews.length > 1 ? (
        <div
          role="group"
          aria-label={ar ? 'اختر درس المعاينة' : 'Choose a preview lesson'}
          className="mt-4 flex flex-wrap gap-2"
        >
          {previews.map((item, idx) => {
            const selected = idx === activeIdx;
            return (
              <button
                key={item.lessonId}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelectIdx(idx)}
                className={`inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-xl border px-3.5 py-2 text-start text-sm font-semibold transition-colors ${
                  selected
                    ? 'border-primary-strong bg-selected text-primary-strong'
                    : 'border-border bg-field text-ink hover:border-border-strong'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                    selected ? 'bg-primary text-primary-ink' : 'bg-elevated text-muted'
                  }`}
                >
                  {idx + 1}
                </span>
                <span className="min-w-0 truncate">{ar ? item.titleAr : item.titleEn}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {previewPlaying ? (
        <video
          key={activePreview.lessonId}
          controls
          autoPlay
          playsInline
          preload="metadata"
          controlsList="nodownload"
          aria-label={ar ? activePreview.titleAr : activePreview.titleEn}
          src={activePreview.streamUrl}
          className="mt-4 aspect-video w-full rounded-xl border border-border bg-black"
        />
      ) : (
        <button
          type="button"
          onClick={onPlay}
          className="group mt-4 flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl border border-border bg-[radial-gradient(circle_at_center,rgba(0,229,245,0.16),transparent_68%),linear-gradient(135deg,var(--color-elevated),var(--color-canvas))] p-5 text-center transition-colors hover:border-primary-strong"
        >
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-ink shadow-lift transition-transform group-hover:scale-105">
            <IconPlay size={24} />
          </span>
          <span className="text-sm font-extrabold text-ink">
            {ar ? 'تشغيل المعاينة المجانية' : 'Play free preview'}
          </span>
          <span className="max-w-[44ch] text-xs text-muted">
            {ar ? activePreview.titleAr : activePreview.titleEn}
          </span>
        </button>
      )}
    </Card>
  );
}
