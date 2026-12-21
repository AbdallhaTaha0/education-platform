import { useEffect, useState } from 'react';
import { apiFetch } from '../../../auth';
import { Card } from '../../../components/ui/Card';
import { IconCheck, IconTrendingUp } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';

interface GradebookItem {
  id: string;
  assessmentId: string;
  lessonId: string;
  courseSlug: string;
  courseTitleAr: string;
  courseTitleEn: string;
  lessonTitleAr: string;
  lessonTitleEn: string;
  assessmentTitleAr: string;
  assessmentTitleEn: string;
  passed: boolean;
  scorePercent: number | null;
  state: string;
  submittedAt: string;
}

interface GradebookData {
  averageScore: number | null;
  totalSubmissions: number;
  passedCount: number;
  items: GradebookItem[];
  weakLessons: GradebookItem[];
}

export function GradebookCard({
  onContinue,
  onOpenAssessment,
}: {
  onContinue: (courseSlug: string, lessonId?: string) => void;
  onOpenAssessment?: (assessmentId: string) => void;
}): JSX.Element | null {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [data, setData] = useState<GradebookData | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ data: GradebookData }>('/assessments/my-gradebook')
      .then((res) => {
        if (active) setData(res.data);
      })
      .catch(() => {
        if (active) setData(null);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!data || data.totalSubmissions === 0) return null;

  return (
    <section className="space-y-3" aria-label={ar ? 'ملخص الأداء والدرجات' : 'Performance summary'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title flex items-center gap-2 text-ink">
          <IconTrendingUp size={18} />
          <span>{ar ? 'ملخص درجاتك وأدائك' : 'Your Performance Summary'}</span>
        </h2>
        <div className="flex items-center gap-3 text-xs font-bold text-muted">
          {data.averageScore !== null ? (
            <span>
              {ar ? 'المتوسط: ' : 'Average: '}
              <span className="text-ink tabular-nums">{data.averageScore}%</span>
            </span>
          ) : null}
          <span>
            {ar ? `ناجح: ${data.passedCount}/${data.totalSubmissions}` : `Passed: ${data.passedCount}/${data.totalSubmissions}`}
          </span>
        </div>
      </div>

      {data.weakLessons.length > 0 ? (
        <Card className="rounded-2xl border border-pending-fg/40 bg-pending-bg/40 !p-4">
          <p className="text-xs font-extrabold text-pending-fg">
            {ar ? 'دروس يُنصح بمراجعتها' : 'Lessons recommended to review'}
          </p>
          <ul className="mt-2 space-y-1.5">
            {data.weakLessons.map((w) => (
              <li key={w.lessonId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => onContinue(w.courseSlug, w.lessonId)}
                  className="font-bold text-ink underline-offset-2 hover:text-primary-strong hover:underline"
                >
                  {ar ? w.lessonTitleAr : w.lessonTitleEn}
                </button>
                {onOpenAssessment ? (
                  <button
                    type="button"
                    onClick={() => onOpenAssessment(w.assessmentId)}
                    className="text-xs font-bold text-primary-strong hover:underline"
                  >
                    {ar ? 'إعادة المحاولة' : 'Retry'}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : data.passedCount > 0 && data.passedCount === data.totalSubmissions ? (
        <Card className="flex items-center gap-2 rounded-2xl !p-4 text-sm font-semibold text-approved-fg">
          <IconCheck size={16} />
          <span>{ar ? 'ممتاز! جميع اختباراتك الأخيرة مُجتازة بنجاح.' : 'Great job! All recent assessments are passed.'}</span>
        </Card>
      ) : null}
    </section>
  );
}
