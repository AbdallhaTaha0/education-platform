import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../../../auth';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { IconInfo } from '../../../components/ui/Icons';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { Notice } from '../../../components/ui/Notice';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import type { AnnouncementDraft } from './announcementDraftStorage';
import type { CourseOption } from './types';

export type { AnnouncementDraft };

interface AnnouncementsSectionProps {
  ar: boolean;
  draft: AnnouncementDraft;
  onDraftChange: (next: AnnouncementDraft) => void;
  onSent?: () => void;
}

export function AnnouncementsSection({
  ar,
  draft,
  onDraftChange,
  onSent,
}: AnnouncementsSectionProps): JSX.Element {
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [annBusy, setAnnBusy] = useState(false);
  const [annConfirmOpen, setAnnConfirmOpen] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (courses.length > 0) return;
    void apiFetch<{ data: { courses: CourseOption[] } }>(
      '/admin/catalog/courses?page=1&pageSize=100',
      { retryOnAuth: true },
    )
      .then((res) => setCourses(res.data.courses ?? []))
      .catch(() => undefined);
  }, [courses.length]);

  function update(patch: Partial<AnnouncementDraft>): void {
    onDraftChange({ ...draft, ...patch });
  }

  function requestAnnouncementConfirm(event: FormEvent): void {
    event.preventDefault();
    if (annBusy) return;
    if (
      !draft.titleAr.trim() ||
      !draft.titleEn.trim() ||
      !draft.bodyAr.trim() ||
      !draft.bodyEn.trim()
    ) {
      setMsg({
        kind: 'error',
        text: ar
          ? 'يرجى إدخال عنوان ونص الإعلان باللغتين العربية والإنجليزية.'
          : 'Please enter the announcement title and message body in both Arabic and English.',
      });
      return;
    }
    setMsg(null);
    setAnnConfirmOpen(true);
  }

  async function sendAnnouncement(): Promise<void> {
    if (annBusy) return;
    setAnnConfirmOpen(false);
    setAnnBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ data: { sentCount: number } }>('/admin/ops/announcements', {
        method: 'POST',
        retryOnAuth: true,
        body: {
          audience: draft.audience,
          courseId: draft.audience === 'COURSE' ? draft.courseId : null,
          titleAr: draft.titleAr.trim(),
          titleEn: draft.titleEn.trim(),
          bodyAr: draft.bodyAr.trim(),
          bodyEn: draft.bodyEn.trim(),
        },
      });
      if (onSent) {
        onSent();
      } else {
        onDraftChange({ ...draft, titleAr: '', titleEn: '', bodyAr: '', bodyEn: '' });
      }
      setMsg({
        kind: 'success',
        text: ar
          ? `تم إرسال الإعلان لـ ${res.data.sentCount} طالب بنجاح.`
          : `Announcement sent to ${res.data.sentCount} students.`,
      });
    } catch (err) {
      setMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : ar ? 'تعذر إرسال الإعلان.' : 'Failed to send announcement.',
      });
    } finally {
      setAnnBusy(false);
    }
  }

  return (
    <>
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
      <Card className="max-w-3xl rounded-2xl border-border bg-surface !p-5">
        <form onSubmit={requestAnnouncementConfirm} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="ann-audience" label={ar ? 'الفئة المستهدفة' : 'Audience'} className="!mb-0">
              <FayqSelect
                id="ann-audience"
                value={draft.audience}
                onChange={(v) => update({ audience: v as AnnouncementDraft['audience'] })}
                options={[
                  { value: 'ALL', label: ar ? 'كل الطلاب' : 'All students' },
                  { value: 'FIRST_SECONDARY', label: ar ? 'أولى ثانوي فقط' : '1st Secondary only' },
                  { value: 'SECOND_SECONDARY', label: ar ? 'تانية ثانوي فقط' : '2nd Secondary only' },
                  { value: 'COURSE', label: ar ? 'مشتركو كورس محدد' : 'Specific course subscribers' },
                ]}
              />
            </Field>
            {draft.audience === 'COURSE' ? (
              <Field id="ann-course" label={ar ? 'اختر الكورس' : 'Course'} className="!mb-0">
                <FayqSelect
                  id="ann-course"
                  value={draft.courseId}
                  onChange={(courseId) => update({ courseId })}
                  options={[
                    { value: '', label: ar ? 'اختر كورس…' : 'Select course…' },
                    ...courses.map((c) => ({
                      value: c.id,
                      label: ar ? c.titleAr : c.titleEn,
                    })),
                  ]}
                />
              </Field>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="ann-title-ar" label={ar ? 'العنوان (عربي)' : 'Title (Arabic)'} className="!mb-0">
              <input
                id="ann-title-ar"
                required
                dir="rtl"
                value={draft.titleAr}
                onChange={(e) => update({ titleAr: e.target.value })}
                className={textInputClassName(false)}
              />
            </Field>
            <Field id="ann-title-en" label={ar ? 'العنوان (إنجليزي)' : 'Title (English)'} className="!mb-0">
              <input
                id="ann-title-en"
                required
                dir="ltr"
                value={draft.titleEn}
                onChange={(e) => update({ titleEn: e.target.value })}
                className={textInputClassName(false)}
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="ann-body-ar" label={ar ? 'نص الرسالة (عربي)' : 'Body (Arabic)'} className="!mb-0">
              <textarea
                id="ann-body-ar"
                required
                rows={4}
                dir="rtl"
                value={draft.bodyAr}
                onChange={(e) => update({ bodyAr: e.target.value })}
                className={`${textInputClassName(false)} py-2.5`}
              />
            </Field>
            <Field id="ann-body-en" label={ar ? 'نص الرسالة (إنجليزي)' : 'Body (English)'} className="!mb-0">
              <textarea
                id="ann-body-en"
                required
                rows={4}
                dir="ltr"
                value={draft.bodyEn}
                onChange={(e) => update({ bodyEn: e.target.value })}
                className={`${textInputClassName(false)} py-2.5`}
              />
            </Field>
          </div>
          <Notice kind="info" inline icon={<IconInfo size={14} />}>
            {ar
              ? 'يُرسَل الإعلان فورًا لجميع الطلاب المطابقين للفئة المستهدفة ولا يمكن التراجع عنه بعد الإرسال.'
              : 'Announcements are delivered immediately to all matching students and cannot be recalled.'}
          </Notice>
          <Button type="submit" variant="admin" disabled={annBusy}>
            {annBusy ? (ar ? 'جاري الإرسال…' : 'Sending…') : ar ? 'إرسال الإعلان الآن' : 'Send announcement'}
          </Button>
        </form>
      </Card>
      <ConfirmDialog
        open={annConfirmOpen}
        title={ar ? 'تأكيد إرسال الإعلان الجماعي' : 'Confirm bulk announcement'}
        body={
          ar
            ? 'سيصل هذا الإعلان كإشعار فوري لكل الطلاب في الفئة المستهدفة. هل أنت متأكد؟'
            : 'This announcement will notify every matching student immediately. Continue?'
        }
        confirmLabel={ar ? 'نعم، أرسل الإعلان' : 'Send now'}
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onConfirm={() => void sendAnnouncement()}
        onCancel={() => setAnnConfirmOpen(false)}
      />
    </>
  );
}
