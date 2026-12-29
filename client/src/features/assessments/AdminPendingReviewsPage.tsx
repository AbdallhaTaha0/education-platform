import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Dialog';
import { FayqSelect } from '../../components/ui/FayqSelect';
import { Pagination, type PageInfo } from '../../components/ui/Pagination';
import { IconArrowEnd, IconBook, IconClock, IconSearch } from '../../components/ui/Icons';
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pagination, setPagination] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const [courseFilter, setCourseFilter] = useState('');
  const [courses, setCourses] = useState<Array<{ id: string; titleAr: string; titleEn: string }>>([]);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const realtimeTick = useRealtimeTick();
  const lastTickRef = useRef(realtimeTick);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (status !== 'authenticated' || user?.role !== 'ADMIN') return;
    void apiFetch<{ data: { courses: Array<{ id: string; titleAr: string; titleEn: string }> } }>(
      '/admin/catalog/courses?page=1&pageSize=100',
      { retryOnAuth: true },
    )
      .then((res) => setCourses(res.data.courses ?? []))
      .catch(() => undefined);
  }, [status, user?.role]);

  const load = useCallback(
    async (silent = false) => {
      const seq = ++loadSeqRef.current;
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
        });
        if (courseFilter) params.set('courseId', courseFilter);
        if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim());
        const res = await assessmentApi<{ reviews: PendingReviewItem[]; pagination?: PageInfo }>(
          `/admin/assessments/pending-reviews?${params.toString()}`,
        );
        if (seq !== loadSeqRef.current) return;
        setReviews(res.reviews);
        if (res.pagination) {
          setPagination(res.pagination);
          setPage(res.pagination.page);
        } else {
          setPagination({ page: 1, pageSize, total: res.reviews.length });
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        if (!silent) setError(errorLabel(err, ar));
      } finally {
        if (!silent && seq === loadSeqRef.current) setLoading(false);
      }
    },
    [ar, page, pageSize, courseFilter, debouncedQuery],
  );

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (status === 'authenticated' && user?.role === 'ADMIN') {
      void loadRef.current(false);
    }
  }, [status, user?.role, page, pageSize, courseFilter]);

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
                  <span
                    className={`me-1.5 inline-flex items-center rounded-full border px-2.5 py-0.5 align-middle text-xs font-bold ${
                      pagination.total === 0
                        ? 'border-border bg-field text-muted'
                        : 'border-pending-fg/50 bg-pending-bg text-pending-fg'
                    }`}
                  >
                    {pagination.total}
                  </span>
                  <span>
                    {ar
                      ? 'تسليم بانتظار التصحيح، مرتبة من الأقدم للأحدث'
                      : 'submissions awaiting grading, oldest first'}
                  </span>
                </p>
              ) : null}
            </div>
          </div>
          <Button variant="secondary" disabled={loading} onClick={() => void load(false)}>
            {ar ? 'تحديث' : 'Refresh'}
          </Button>
        </div>

        {error ? <Notice kind="error">{error}</Notice> : null}
        {reviews !== null ? (
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1 sm:max-w-md">
              <label htmlFor="pending-reviews-filter" className="mb-1.5 block text-sm font-semibold text-ink">
                {ar ? 'بحث في الواجبات المعلّقة' : 'Filter pending reviews'}
              </label>
              <div className="relative">
                <span aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted">
                  <IconSearch size={16} />
                </span>
                <input
                  id="pending-reviews-filter"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={ar ? 'ابحث باسم الطالب أو الكورس أو الاختبار…' : 'Search student, course, or task…'}
                  className="min-h-[44px] w-full rounded-control border border-border-strong bg-field py-2 pe-3.5 ps-10 text-sm text-ink placeholder:text-muted focus:border-primary-strong focus:outline-2 focus:outline-transparent focus:ring-2 focus:ring-primary/25"
                />
              </div>
            </div>
            {courses.length > 0 ? (
              <div className="min-w-[220px]">
                <label htmlFor="pending-reviews-course" className="mb-1.5 block text-sm font-semibold text-ink">
                  {ar ? 'تصفية حسب الكورس' : 'Filter by course'}
                </label>
                <FayqSelect
                  id="pending-reviews-course"
                  value={courseFilter}
                  onChange={(val) => {
                    setCourseFilter(val);
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: ar ? 'كل الكورسات' : 'All courses' },
                    ...courses.map((c) => ({ value: c.id, label: ar ? c.titleAr : c.titleEn })),
                  ]}
                />
              </div>
            ) : null}
          </div>
        ) : null}
        {loading && reviews === null ? (
          <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} />
        ) : reviews && reviews.length === 0 ? (
          <EmptyState
            text={
              courseFilter || query.trim()
                ? ar
                  ? 'لا توجد واجبات بانتظار المراجعة تطابق التصفية الحالية.'
                  : 'No pending reviews match the current filter.'
                : ar
                  ? 'لا توجد واجبات بانتظار المراجعة حاليًا.'
                  : 'All caught up! No homework submissions are waiting for review.'
            }
            action={
              courseFilter || query.trim() ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setCourseFilter('');
                    setQuery('');
                    setPage(1);
                  }}
                >
                  {ar ? 'مسح التصفية' : 'Clear filters'}
                </Button>
              ) : undefined
            }
          />
        ) : reviews ? (() => {
          const filtered = reviews;
          return (
          <div className="space-y-4">
            {filtered.length === 0 ? (
              <EmptyState
                text={ar ? 'لا توجد نتائج مطابقة للبحث.' : 'No matching pending reviews.'}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setCourseFilter('');
                      setPage(1);
                    }}
                  >
                    {ar ? 'مسح التصفية' : 'Clear filters'}
                  </Button>
                }
              />
            ) : (
            <ul className="space-y-3" data-testid="admin-pending-reviews-list">
            {filtered.map((item) => {
              const deepHref = `#/admin/courses/${encodeURIComponent(item.courseId)}?tab=assessments&section=${encodeURIComponent(item.sectionId)}&lesson=${encodeURIComponent(item.lessonId)}&assessment=${encodeURIComponent(item.assessmentId)}&submission=${encodeURIComponent(item.submissionId)}`;
              const claimedByOther = Boolean(item.reviewClaim && item.reviewClaim.adminId !== user?.id);
              return (
                <li key={item.submissionId}>
                  <Card className="rounded-2xl border-border bg-surface !p-5 transition-colors hover:border-admin-border">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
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
                          <bdi>
                            <time dateTime={item.createdAt}>
                              {new Date(item.createdAt).toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </time>
                          </bdi>
                        </p>
                      </div>
                      <a
                        href={deepHref}
                        className={`inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-control px-4 py-2 text-sm no-underline transition-colors sm:w-auto ${
                          claimedByOther
                            ? 'border border-border bg-field font-bold text-muted hover:border-border-strong hover:text-ink'
                            : 'border border-admin-border bg-admin font-extrabold text-admin-ink shadow-rest hover:bg-admin-hover'
                        }`}
                      >
                        <span>
                          {claimedByOther
                            ? ar
                              ? 'فتح على أي حال'
                              : 'Open anyway'
                            : ar
                              ? 'مراجعة الحل'
                              : 'Review submission'}
                        </span>
                        <IconArrowEnd size={16} />
                      </a>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
            )}
            {pagination.total > pagination.pageSize ? (
              <Pagination
                {...pagination}
                id="admin-pending-reviews"
                disabled={loading}
                onPage={setPage}
                onSize={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            ) : null}
          </div>
          );
        })() : null}
      </Container>
    </main>
  );
}
