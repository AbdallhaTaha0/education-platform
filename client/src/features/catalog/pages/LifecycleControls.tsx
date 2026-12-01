import { useEffect, useState } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { IconCheck, IconEdit } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { fetchLifecycleActions, transitionCourse } from '../api/client';
import type { LifecycleAction } from '../types/models';

export function LifecycleControls({
  courseId,
  status,
  onChanged,
}: {
  courseId: string;
  status: string;
  onChanged: () => Promise<void>;
}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [actions, setActions] = useState<LifecycleAction[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [confirmDraft, setConfirmDraft] = useState(false);

  useEffect(() => {
    let live = true;
    setError(null);
    setActions([]);
    setLoaded(false);
    void fetchLifecycleActions(courseId)
      .then((a) => {
        if (live) {
          setActions(a);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (live) {
          setError('SERVICE_ERROR');
          setLoaded(true);
        }
      });
    return () => {
      live = false;
    };
  }, [courseId, status, retry]);

  const target = ({ DRAFT: 'PROCESSING', PROCESSING: 'READY', READY: 'PUBLISHED' } as Record<
    string,
    string
  >)[status];
  const next = actions.find((a) => a.action === target);
  const draft = status === 'PUBLISHED' ? actions.find((a) => a.action === 'DRAFT' && a.enabled) : undefined;

  async function run(action = next): Promise<void> {
    if (!action?.enabled || busy) return;
    setBusy(true);
    setError(null);
    try {
      const changed = await transitionCourse(courseId, action.action);
      if (changed.id !== courseId) {
        window.location.hash = `#/admin/courses/${changed.id}`;
      } else {
        await onChanged();
      }
      setConfirmDraft(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="my-5 space-y-3 rounded-xl border border-admin-border/70 bg-admin-surface p-4"
      aria-label={t.actionTransition}
    >
      {draft ? (
        <>
          <FormActions className="mt-0">
            <Button
              variant="secondary"
              data-testid="return-course-to-draft"
              disabled={busy || !draft}
              onClick={() => setConfirmDraft(true)}
            >
              <IconEdit size={16} />
              <span>{ar ? 'إنشاء / فتح مسودة التعديل' : 'Create / open editing draft'}</span>
            </Button>
          </FormActions>
          <p className="text-sm text-muted">
            {ar
              ? 'تقدر تعدّل على مسودة مستقلة والنسخة الحالية تفضل منشورة للطلاب، وبعدين تنشر المسودة لما تجهز.'
              : 'Edit a separate draft while the current version stays published. Publish the draft when it is ready.'}
          </p>
        </>
      ) : null}

      <ConfirmDialog
        open={confirmDraft}
        title={ar ? 'فتح مسودة للتعديل' : 'Edit a separate draft'}
        body={
          ar
            ? 'النسخة المنشورة هتفضل شغّالة للطلاب أثناء ما بتعدّل. التعديلات الجديدة مش هتظهر غير لما تنشر المسودة، واشتراكات الطلاب وتقدمهم هيفضلوا محفوظين.'
            : 'Students keep the current published version during editing. Draft changes become visible only when you publish them; subscriptions and progress remain unchanged.'
        }
        confirmLabel={ar ? 'فتح مسودة التعديل' : 'Open editing draft'}
        cancelLabel={t.actionCancel}
        onConfirm={() => void run(draft)}
        onCancel={() => {
          if (!busy) setConfirmDraft(false);
        }}
      />

      {error ? (
        <>
          <Notice kind="error">{localizeCode(t, error)}</Notice>
          <FormActions className="mt-3">
            <Button variant="secondary" onClick={() => setRetry((n) => n + 1)}>
              {t.retryLabel}
            </Button>
          </FormActions>
        </>
      ) : null}

      {next ? (
        <>
          <FormActions className="mt-0">
            <Button
              variant="admin"
              disabled={busy || !next.enabled}
              disabledReason={
                busy
                  ? undefined
                  : {
                      ar: 'الخطوة دي مش متاحة في حالة الكورس الحالية. حدّث حالة الكورس عشان تكمل الخطوات بالترتيب.',
                      en: 'This step is unavailable in the current course state. Refresh the course status to follow the steps in order.',
                    }
              }
              onClick={() => void run()}
            >
              <IconCheck size={16} />
              <span>
                {target === 'PROCESSING'
                  ? ar
                    ? 'بدء تجهيز الفيديوهات'
                    : 'Start processing'
                  : target === 'READY'
                    ? ar
                      ? 'التأكد من جاهزية الفيديوهات'
                      : 'Check video readiness'
                    : ar
                      ? 'نشر الكورس'
                      : 'Publish course'}
              </span>
            </Button>
          </FormActions>
          <p className="text-sm text-muted">
            {target === 'PROCESSING'
              ? ar
                ? 'كمّل بيانات الكورس بالعربي والإنجليزي، وأضف خطة اشتراك ودروس بفيديوهات مرفوعة.'
                : 'Complete bilingual details, an offer, lessons and uploaded videos.'
              : target === 'READY'
                ? ar
                  ? 'لازم كل الفيديوهات تكون جاهزة للمشاهدة قبل ما تكمل.'
                  : 'Every video must be ready before continuing.'
                : ar
                  ? 'الخادم بيتأكد إن كل البيانات كاملة والفيديوهات جاهزة قبل النشر.'
                  : 'The server checks bilingual content and video readiness before publication.'}
          </p>
        </>
      ) : status === 'PUBLISHED' ? (
        <Notice kind="success" inline>
          {ar ? 'الكورس منشور ومتاح للمشتركين.' : 'The course is published and available to subscribers.'}
        </Notice>
      ) : status === 'ARCHIVED' ? (
        <p className="text-sm font-semibold text-muted">
          {ar ? 'استعيد الكورس من الأرشيف الأول عشان تقدر تعدّل عليه.' : 'Restore the course from the archive to continue.'}
        </p>
      ) : !loaded && !error ? (
        <p className="text-sm text-muted">{t.loading}</p>
      ) : !error ? (
        <Notice kind="info" inline>
          {ar
            ? 'مفيش خطوة متاحة دلوقتي. راجع قائمة جاهزية النشر فوق.'
            : 'No transition action is currently available. Review the readiness checklist above.'}
        </Notice>
      ) : null}
    </div>
  );
}
