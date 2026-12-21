import { useEffect, useState } from 'react';
import { Card, Container } from '../../components/ui/Card';
import { Loading, Notice } from '../../components/ui/Notice';
import { IconBook, IconCheck, IconClock, IconTrendingUp } from '../../components/ui/Icons';
import { useLang } from '../../i18n';
import { displayDeadline } from '../academic/model';

interface PublicReportData {
  generatedAt: string;
  expiresAt: string;
  label: string | null;
  student: { displayName: string; schoolYear: string | null };
  summary: {
    activeCourses: number;
    totalCompletedLessons: number;
    passedAssessments: number;
    last30DaysSessions: number;
    last30DaysWatchedMinutes: number;
  };
  courses: Array<{
    courseId: string;
    titleAr: string;
    titleEn: string;
    grade: string | null;
    active: boolean;
    expiresAt: string | null;
    completedLessons: number;
    totalLessons: number;
    completionPercent: number;
  }>;
  assessments: Array<{
    id: string;
    titleAr: string;
    titleEn: string;
    courseTitleAr: string;
    courseTitleEn: string;
    kind: string;
    passed: boolean;
    scorePercent: number | null;
    submittedAt: string;
  }>;
}

export function PublicParentReportPage({ token }: { token: string }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [data, setData] = useState<PublicReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorKind, setErrorKind] = useState<'EXPIRED' | 'FAILED' | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorKind(null);
    fetch(`/api/public/parent-reports/${encodeURIComponent(token)}`, {
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(res.status === 404 ? 'EXPIRED' : 'FAILED');
        }
        const json = (await res.json()) as { data?: PublicReportData };
        if (!json?.data) throw new Error('FAILED');
        return json.data;
      })
      .then((payload) => {
        if (active) setData(payload);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorKind(err instanceof Error && err.message === 'EXPIRED' ? 'EXPIRED' : 'FAILED');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const error =
    errorKind === 'EXPIRED'
      ? ar
        ? 'هذا الرابط غير صالح أو انتهت صلاحيته أو تم إلغاؤه.'
        : 'This report link is invalid, expired, or has been revoked.'
      : errorKind === 'FAILED'
        ? ar
          ? 'تعذّر تحميل تقرير الطالب حالياً. حاول مرة أخرى.'
          : 'Could not load the student report right now. Please try again.'
        : null;

  const gradeLabel =
    data?.student.schoolYear === 'SECONDARY_1'
      ? ar
        ? 'الصف الأول الثانوي'
        : '1st Secondary'
      : data?.student.schoolYear === 'SECONDARY_2'
        ? ar
          ? 'الصف الثاني الثانوي'
          : '2nd Secondary'
        : null;

  return (
    <main id="main" className="py-8 md:py-12">
      <Container>
        <div className="mx-auto max-w-4xl space-y-6 text-start">
          <header className="border-b border-border/70 pb-5">
            <p className="text-xs font-extrabold text-primary-strong">
              {ar ? 'منصة فائق · تقرير متابعة ولي الأمر' : 'FAYQ · Parent Progress Report'}
            </p>
            <h1 className="page-title mt-1 text-ink">
              {data ? data.student.displayName : ar ? 'تقرير متابعة الطالب' : 'Student Progress Report'}
            </h1>
            {data ? (
              <p className="mt-1.5 text-sm text-muted">
                {gradeLabel ? `${gradeLabel} · ` : ''}
                {ar ? 'آخر تحديث: ' : 'Updated: '}
                {displayDeadline(data.generatedAt, lang)}
              </p>
            ) : null}
          </header>

          {loading ? <Loading text={ar ? 'جاري تحميل التقرير...' : 'Loading report...'} /> : null}
          {!loading && error ? <Notice kind="error" inline>{error}</Notice> : null}

          {!loading && data ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card className="rounded-2xl !p-4">
                  <p className="text-xs font-semibold text-muted">
                    {ar ? 'الدورات النشطة' : 'Active courses'}
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">
                    {data.summary.activeCourses}
                  </p>
                </Card>
                <Card className="rounded-2xl !p-4">
                  <p className="text-xs font-semibold text-muted">
                    {ar ? 'الدروس المكتملة' : 'Completed lessons'}
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">
                    {data.summary.totalCompletedLessons}
                  </p>
                </Card>
                <Card className="rounded-2xl !p-4">
                  <p className="text-xs font-semibold text-muted">
                    {ar ? 'مشاهدات آخر 30 يوم' : '30-day views'}
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">
                    {data.summary.last30DaysSessions}
                  </p>
                </Card>
                <Card className="rounded-2xl !p-4">
                  <p className="text-xs font-semibold text-muted">
                    {ar ? 'دقائق المشاهدة (30 يوم)' : 'Watch minutes (30d)'}
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">
                    {data.summary.last30DaysWatchedMinutes}
                  </p>
                </Card>
              </div>

              <section className="space-y-3">
                <h2 className="section-title flex items-center gap-2 text-ink">
                  <IconBook size={18} />
                  <span>{ar ? 'الدورات والتقدم الدراسي' : 'Courses & Progress'}</span>
                </h2>
                {data.courses.length === 0 ? (
                  <Card className="rounded-2xl !p-5 text-sm text-muted">
                    {ar ? 'لا توجد اشتراكات مسجّلة حتى الآن.' : 'No subscriptions recorded yet.'}
                  </Card>
                ) : (
                  <div className="space-y-3">
                    {data.courses.map((course) => (
                      <Card key={course.courseId} className="rounded-2xl !p-4 sm:!p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-base font-extrabold text-ink">
                            {ar ? course.titleAr : course.titleEn}
                          </h3>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              course.active
                                ? 'bg-approved-bg text-approved-fg'
                                : 'bg-interactive text-muted'
                            }`}
                          >
                            {course.active ? (ar ? 'نشط' : 'Active') : ar ? 'منتهي' : 'Expired'}
                          </span>
                        </div>
                        <div className="mt-3 flex items-center gap-3">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-interactive">
                            <div
                              className="h-full rounded-full bg-primary transition-all"
                              style={{ width: `${course.completionPercent}%` }}
                            />
                          </div>
                          <span className="shrink-0 text-xs font-bold text-ink tabular-nums">
                            {course.completedLessons}/{course.totalLessons} ({course.completionPercent}%)
                          </span>
                        </div>
                        {course.expiresAt ? (
                          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                            <IconClock size={13} />
                            <span>
                              {ar ? 'ينتهي في: ' : 'Expires: '}
                              {displayDeadline(course.expiresAt, lang)}
                            </span>
                          </p>
                        ) : null}
                      </Card>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <h2 className="section-title flex items-center gap-2 text-ink">
                  <IconTrendingUp size={18} />
                  <span>{ar ? 'أحدث نتائج الاختبارات والواجبات' : 'Recent Assessments & Homework'}</span>
                </h2>
                {data.assessments.length === 0 ? (
                  <Card className="rounded-2xl !p-5 text-sm text-muted">
                    {ar ? 'لا توجد اختبارات مُقيّمة حتى الآن.' : 'No graded assessments yet.'}
                  </Card>
                ) : (
                  <div className="space-y-2.5">
                    {data.assessments.map((a) => (
                      <Card
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl !p-4"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-extrabold text-ink">
                            {ar ? a.titleAr : a.titleEn}
                          </p>
                          <p className="mt-0.5 text-xs text-muted">
                            {ar ? a.courseTitleAr : a.courseTitleEn} ·{' '}
                            {displayDeadline(a.submittedAt, lang)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {a.scorePercent !== null ? (
                            <span className="text-sm font-extrabold text-ink tabular-nums">
                              {a.scorePercent}%
                            </span>
                          ) : null}
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              a.passed
                                ? 'bg-approved-bg text-approved-fg'
                                : 'bg-rejected-bg text-rejected-fg'
                            }`}
                          >
                            {a.passed ? <IconCheck size={12} /> : null}
                            {a.passed ? (ar ? 'ناجح' : 'Passed') : ar ? 'يحتاج مراجعة' : 'Needs review'}
                          </span>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>
      </Container>
    </main>
  );
}
