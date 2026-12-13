import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Dialog';
import { IconArrowEnd, IconBook, IconClock } from '../../components/ui/Icons';
import { EmptyState, Loading, Notice } from '../../components/ui/Notice';
import { useRealtimeTick } from '../notifications/context';
import { assessmentApi, errorLabel } from './api';

interface ReviewClaim {
  adminId: string;
  adminName: string;
  expiresAt: string;
}

interface PendingReviewItem {
  submissionId: string;
  createdAt: string;
  reviewVersion: number;
  reviewClaim: ReviewClaim | null;
  studentName: string;
  studentEmail: string | null;
  assessmentId: string;
  assessmentTitleAr: string;
  assessmentTitleEn: string;
  lessonId: string;
  lessonTitleAr: string;
  lessonTitleEn: string;
  sectionId: string;
  courseId: string;
  courseTitleAr: string;
  courseTitleEn: string;
}

export function AdminPendingReviewsPage(): JSX.Element {
  const { status, user } = useAuth();
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [reviews, setReviews] = useState<PendingReviewItem[] | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const realtimeTick = useRealtimeTick();
  const lastTickRef = useRef(realtimeTick);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const res = await assessmentApi<{ reviews: PendingReviewItem[] }>(
          '/admin/assessments/pending-reviews',
        );
        setReviews(res.reviews);
      } catch (err) {
        if (!silent) setError(errorLabel(err, ar));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [ar],
  );

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (status === 'authenticated' && user?.role === 'ADMIN') {
      void loadRef.current(false);
    }
  }, [status, user?.role]);

  useEffect(() => {
    if (realtimeTick === lastTickRef.current) return;
    lastTickRef.current = realtimeTick;
    if (status === 'authenticated' && user?.role === 'ADMIN') {
      void loadRef.current(true);
    }
  }, [realtimeTick, status, user?.role]);

  if (status === 'loading') {
    return (
      <main id="main" className="py-8">
        <Container>
          <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} />
        </Container>
      </main>
    );
  }

  if (user?.role !== 'ADMIN') {
    return (
      <main id="main" className="py-8">
        <Container>
          <Notice kind="error">{ar ? 'هذه الصفحة للإدارة فقط.' : 'Admin access is required.'}</Notice>
        </Container>
      </main>
    );
  }

  return (
    <main id="main" className="py-6 text-start md:py-8">
      <Container>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
              aria-hidden="true"
            >
              <IconBook size={20} />
            </span>
            <div>
              <h1 className="page-title text-ink">
                {ar ? 'واجبات بانتظار المراجعة' : 'Pending homework reviews'}
              </h1>
              {reviews !== null ? (
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {ar
                    ? `${reviews.length} تسليم بانتظار التصحيح مرتبة من الأقدم للأحدث`
                    : `${reviews.length} submissions awaiting grading, oldest first`}
                </p>
              ) : null}
            </div>
          </div>
          <Button variant="secondary" disabled={loading} onClick={() => void load(false)}>
            {ar ? 'تحديث' : 'Refresh'}
          </Button>
        </div>

        {error ? <Notice kind="error">{error}</Notice> : null}
        {loading && reviews === null ? (
          <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} />
        ) : reviews && reviews.length === 0 ? (
          <EmptyState
            text={
              ar
                ? 'ممتاز! مفيش واجبات بانتظار المراجعة دلوقتي.'
                : 'All caught up! No homework submissions are waiting for review.'
            }
          />
        ) : reviews ? (() => {
          const q = query.trim().toLowerCase();
          const filtered = q
            ? reviews.filter((item) =>
                [
                  item.studentName,
                  item.studentEmail ?? '',
                  item.courseTitleAr,
                  item.courseTitleEn,
                  item.assessmentTitleAr,
                  item.assessmentTitleEn,
                ].some((v) => v.toLowerCase().includes(q)),
              )
            : reviews;
          return (
          <div className="space-y-4">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ar ? 'ابحث باسم الطالب أو الكورس أو الاختبار…' : 'Filter by student, course, or assessment…'}
              aria-label={ar ? 'بحث في الواجبات المعلّقة' : 'Filter pending homework reviews'}
              className="min-h-[44px] w-full max-w-md rounded-control border border-border-strong bg-field px-3.5 py-2 text-sm text-ink placeholder:text-muted focus:border-primary-strong focus:outline-2 focus:outline-transparent focus:ring-2 focus:ring-primary/25"
            />
            {filtered.length === 0 ? (
              <EmptyState text={ar ? 'مفيش نتائج مطابقة للبحث.' : 'No matching pending reviews.'} />
            ) : (
            <ul className="space-y-3" data-testid="admin-pending-reviews-list">
            {filtered.map((item) => {
              const deepHref = `#/admin/courses/${encodeURIComponent(item.courseId)}?tab=assessments&section=${encodeURIComponent(item.sectionId)}&lesson=${encodeURIComponent(item.lessonId)}&assessment=${encodeURIComponent(item.assessmentId)}&submission=${encodeURIComponent(item.submissionId)}`;
              return (
                <li key={item.submissionId}>
                  <Card className="rounded-2xl border-border bg-surface !p-5 transition-colors hover:border-admin-border">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge
                            tone="pending"
                            text={ar ? 'بانتظار المراجعة' : 'Pending review'}
                          />
                          {item.reviewClaim ? (
                            <span
                              data-testid={`pending-claim-${item.submissionId}`}
                              className="inline-flex items-center rounded-full border border-admin-border bg-admin-selected px-2.5 py-0.5 text-xs font-bold text-admin"
                            >
                              {item.reviewClaim.adminId === user?.id
                                ? ar
                                  ? 'قيد مراجعتك'
                                  : 'Claimed by you'
                                : ar
                                  ? `قيد المراجعة بواسطة ${item.reviewClaim.adminName}`
                                  : `Being reviewed by ${item.reviewClaim.adminName}`}
                            </span>
                          ) : null}
                          <strong className="text-base font-extrabold text-ink">
                            {item.studentName}
                          </strong>
                          {item.studentEmail ? (
                            <span dir="ltr" className="text-xs text-muted">
                              {item.studentEmail}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm font-bold text-ink">
                          {ar ? item.assessmentTitleAr : item.assessmentTitleEn}
                        </p>
                        <p className="text-xs text-muted">
                          {ar ? item.courseTitleAr : item.courseTitleEn} ·{' '}
                          {ar ? item.lessonTitleAr : item.lessonTitleEn}
                        </p>
                        <p className="flex items-center gap-1.5 text-xs text-muted tabular-nums">
                          <IconClock size={12} />
                          <time dateTime={item.createdAt}>
                            {new Date(item.createdAt).toLocaleString(ar ? 'ar-EG' : 'en-GB')}
                          </time>
                        </p>
                      </div>
                      <a
                        href={deepHref}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-control bg-admin-accent px-4 py-2 text-sm font-extrabold text-admin-accent-ink no-underline shadow-rest transition-colors hover:bg-admin-hover"
                      >
                        <span>{ar ? 'مراجعة الحل' : 'Review submission'}</span>
                        <IconArrowEnd size={16} />
                      </a>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
            )}
          </div>
          );
        })() : null}
      </Container>
    </main>
  );
}
