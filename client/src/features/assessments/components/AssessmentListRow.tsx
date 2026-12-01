import { Button } from '../../../components/ui/Button';
import { StatusBadge } from '../../../components/ui/Dialog';
import { IconCheck, IconEdit, IconReceipt } from '../../../components/ui/Icons';
import { PreparationPanel } from '../ProgramSettings';
import { revisionSnapshot, type Entry, type TransitionFeedback } from './types';

export function AssessmentListRow({
  entry,
  ar,
  busy,
  publishedSnapshot,
  transitionFeedback,
  onEdit,
  onTransition,
  onReview,
}: {
  entry: Entry;
  ar: boolean;
  busy: boolean;
  publishedSnapshot?: string;
  transitionFeedback: TransitionFeedback | null;
  onEdit: (entry: Entry) => void;
  onTransition: (id: string, action: string) => void;
  onReview: (entry: Entry) => void;
}): JSX.Element {
  const label = (a: string, e: string): string => (ar ? a : e);
  const alreadyPublished =
    entry.status === 'PUBLISHED' && publishedSnapshot === revisionSnapshot(entry);
  const hasProgram = entry.content.questions.some((q) => q.type === 'PROGRAM');

  const statusText =
    entry.status === 'PUBLISHED'
      ? label('منشور', 'Published')
      : entry.status === 'ARCHIVED'
        ? label('مؤرشف', 'Archived')
        : label('مسودة', 'Draft');

  return (
    <div
      data-admin-assessment={entry.id}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4 text-start transition-colors hover:border-admin-border"
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-base font-extrabold text-ink">
            {ar ? entry.content.titleAr : entry.content.titleEn}
          </strong>
          <StatusBadge
            tone={
              entry.status === 'PUBLISHED'
                ? 'success'
                : entry.status === 'ARCHIVED'
                  ? 'info'
                  : 'pending'
            }
            text={`${statusText} · ${entry.required ? label('مطلوب', 'Required') : label('اختياري', 'Optional')}`}
          />
        </div>
        <p className="text-xs tabular-nums text-muted">
          {label('النسخة', 'Revision')} {entry.version} ·{' '}
          {label(
            'النسخة المنشورة بتفضل متاحة للطلاب وإنت بتعدّل المسودة',
            'The published revision stays available while the draft changes',
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => onEdit(entry)}>
          <IconEdit size={15} />
          <span>{label('تعديل', 'Edit')}</span>
        </Button>
        {!hasProgram ? (
          <Button
            variant="admin"
            size="sm"
            data-testid={`assessment-publish-${entry.id}`}
            disabled={busy || alreadyPublished}
            disabledReason={
              busy
                ? undefined
                : label(
                    'التعديلات دي منشورة بالفعل. اعمل تعديلات جديدة واحفظها الأول قبل ما تنشر تاني.',
                    'These changes are already published. Save new changes before publishing again.',
                  )
            }
            onClick={() => onTransition(entry.id, 'publish')}
          >
            <IconCheck size={15} />
            <span>
              {alreadyPublished ? label('تم النشر', 'Published') : label('نشر النسخة', 'Publish revision')}
            </span>
          </Button>
        ) : null}
        <Button
          disabled={busy}
          variant="secondary"
          size="sm"
          onClick={() => onTransition(entry.id, 'archive')}
        >
          {label('أرشفة', 'Archive')}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onReview(entry)}>
          <IconReceipt size={15} />
          <span>{label('الحلول المرسلة', 'Submissions')}</span>
        </Button>
      </div>

      {hasProgram ? (
        <PreparationPanel
          key={JSON.stringify(entry.content)}
          assessmentId={entry.id}
          onPublish={() => onTransition(entry.id, 'publish')}
        />
      ) : null}
      {transitionFeedback?.id === entry.id ? (
        <p
          role={transitionFeedback.kind === 'error' ? 'alert' : 'status'}
          className={`w-full text-sm font-semibold ${
            transitionFeedback.kind === 'error' ? 'text-error-fg' : 'text-success-fg'
          }`}
        >
          {transitionFeedback.message}
        </p>
      ) : null}
    </div>
  );
}
