import { usePublicData } from '../../../seo/publicData';
import { publicHref } from '../../../seo/paths';
import { useEffect, useState } from 'react';
import { useLang, localizeCode } from '../../../i18n';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { PackageCards } from '../../academic/PackageCards';
import { gradeLabel } from '../../academic/model';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { IconArrowEnd, IconClose } from '../../../components/ui/Icons';
import { EmptyState, Notice } from '../../../components/ui/Notice';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { usePublicCourses } from '../hooks/usePublicCourses';
import { useOwnedCourseIds } from '../hooks/useOwnedCourseIds';
import { fetchPublicSubjects, fetchPublicTeachers } from '../api/client';
import type { PublicSubject, PublicTeacher } from '../types/models';
import { CourseCard } from '../components/CourseCard';
import { CatalogFilterBar } from '../components/CatalogFilterBar';
import { findClosestCourseSuggestion } from '../searchSuggestions';

export function PublicCatalogSections({
  compact = false,
  compactGrade = '',
  onCompactGradeChange,
}: {
  onSelect: (slug: string) => void;
  compact?: boolean;
  compactGrade?: string;
  onCompactGradeChange?: (grade: string) => void;
}): JSX.Element {
  const { t, lang } = useLang();
  const { loading, courses, error, reload } = usePublicCourses();
  const ownedCourseIds = useOwnedCourseIds();
  const [subjects, setSubjects] = useState<PublicSubject[]>([]);
  const [teachers, setTeachers] = useState<PublicTeacher[]>([]);
  const publicData = usePublicData();
  const deferQuerySync = !compact && publicData !== null;
  const readInitialParam = (k: string): string => {
    if (deferQuerySync || typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get(k) ?? '';
  };
  const [querySynced, setQuerySynced] = useState(() => !deferQuerySync);
  const [grade, setGrade] = useState(() => (compact ? '' : readInitialParam('grade')));
  const [subjectId, setSubjectId] = useState(() => (compact ? '' : readInitialParam('subject')));
  const [teacherId, setTeacherId] = useState(() => (compact ? '' : readInitialParam('teacher')));
  const [term, setTerm] = useState(() => (compact ? '' : readInitialParam('term')));
  const [year, setYear] = useState(() => (compact ? '' : readInitialParam('year')));
  const [kind, setKind] = useState(() => (compact ? '' : readInitialParam('kind')));
  const [query, setQuery] = useState(() => (compact ? '' : readInitialParam('q')));
  const [sortBy, setSortBy] = useState<'newest' | 'title' | 'price_asc'>('newest');

  useEffect(() => {
    if (!deferQuerySync || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const g = params.get('grade') ?? '';
    const s = params.get('subject') ?? '';
    const te = params.get('teacher') ?? '';
    const tm = params.get('term') ?? '';
    const yr = params.get('year') ?? '';
    const kd = params.get('kind') ?? '';
    const q = params.get('q') ?? '';
    if (g) setGrade(g);
    if (s) setSubjectId(s);
    if (te) setTeacherId(te);
    if (tm) setTerm(tm);
    if (yr) setYear(yr);
    if (kd) setKind(kd);
    if (q) setQuery(q);
    setQuerySynced(true);
  }, [deferQuerySync]);

  useEffect(() => {
    if (compact || !querySynced || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const setOrDel = (k: string, v: string) => (v ? params.set(k, v) : params.delete(k));
    setOrDel('grade', grade);
    setOrDel('subject', subjectId);
    setOrDel('teacher', teacherId);
    setOrDel('term', term);
    setOrDel('year', year);
    setOrDel('kind', kind);
    setOrDel('q', query.trim());
    const qs = params.toString();
    const nextUrl = window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash;
    if (nextUrl !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [compact, querySynced, grade, subjectId, teacherId, term, year, kind, query]);

  useEffect(() => {
    let live = true;
    void Promise.all([fetchPublicSubjects(), fetchPublicTeachers()])
      .then(([s, te]) => {
        if (live) {
          setSubjects(s);
          setTeachers(te);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const availableYears = [
    ...new Set(courses.map((c) => c.academic?.academicYear).filter((v): v is string => !!v)),
  ]
    .sort()
    .reverse();

  const hasActiveFilters = Boolean(query || grade || subjectId || teacherId || term || year || kind);

  const filtered = compact
    ? courses.filter(
        (course) =>
          (!compactGrade || course.academic?.grade === compactGrade) &&
          (!subjectId || course.subject?.id === subjectId) &&
          (!teacherId || course.teacher?.id === teacherId),
      )
    : courses.filter(
        (c) =>
          (!grade || c.academic?.grade === grade) &&
          (!subjectId || c.subject?.id === subjectId) &&
          (!teacherId || c.teacher?.id === teacherId) &&
          (!term || c.academic?.term === Number(term)) &&
          (!year || c.academic?.academicYear === year) &&
          (!kind || c.academic?.courseKind === kind) &&
          (!query ||
            `${c.titleAr} ${c.titleEn} ${c.descriptionAr} ${c.descriptionEn}`
              .toLowerCase()
              .includes(query.toLowerCase())),
      );

  const sorted = compact
    ? filtered
    : [...filtered].sort((a, b) => {
        if (sortBy === 'title') {
          const at = lang === 'ar' ? a.titleAr : a.titleEn;
          const bt = lang === 'ar' ? b.titleAr : b.titleEn;
          return at.localeCompare(bt, lang === 'ar' ? 'ar' : 'en');
        }
        if (sortBy === 'price_asc') {
          const ap = a.plans.length > 0 ? Math.min(...a.plans.map((p) => p.currentPricePiastres)) : Number.POSITIVE_INFINITY;
          const bp = b.plans.length > 0 ? Math.min(...b.plans.map((p) => p.currentPricePiastres)) : Number.POSITIVE_INFINITY;
          return ap - bp;
        }
        const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0;
        const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0;
        return bTime - aTime;
      });

  const kindLabel = (value: string): string => {
    if (value === 'MONTHLY_EXPLANATION') return lang === 'ar' ? 'شرح شهري' : 'Monthly course';
    if (value === 'REVISION') return lang === 'ar' ? 'مراجعات' : 'Revision';
    return value;
  };

  function clearAllFilters(): void {
    setQuery('');
    setGrade('');
    setSubjectId('');
    setTeacherId('');
    setTerm('');
    setYear('');
    setKind('');
  }

  const Heading = compact ? 'h1' : 'h2';

  return (
    <>
      {!compact ? (
        <CatalogFilterBar
          subjects={subjects}
          teachers={teachers}
          years={availableYears}
          grade={grade}
          subjectId={subjectId}
          teacherId={teacherId}
          term={term}
          year={year}
          kind={kind}
          query={query}
          onGradeChange={setGrade}
          onSubjectChange={setSubjectId}
          onTeacherChange={setTeacherId}
          onTermChange={setTerm}
          onYearChange={setYear}
          onKindChange={setKind}
          onQueryChange={setQuery}
        />
      ) : null}
      <section
        className={compact ? 'pb-12 pt-10 md:pt-14' : 'py-8 md:py-10'}
        aria-labelledby="catalog-title"
      >
        <Container>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="text-start">
              <Heading
                id="catalog-title"
                className="scroll-mt-[100px] text-balance text-[clamp(24px,2.5vw,34px)] font-extrabold text-ink"
                tabIndex={compact ? -1 : undefined}
              >
                {compact
                  ? lang === 'ar'
                    ? 'الكورسات المتاحة'
                    : 'Available courses'
                  : t.navCourses}
              </Heading>
              <p className="mt-1.5 text-sm font-semibold text-primary-strong">
                {compact
                  ? lang === 'ar'
                    ? 'اختر الدورة المناسبة لك'
                    : 'Find your content'
                  : lang === 'ar'
                    ? 'تعلّم بالطريقة التي تناسبك'
                    : 'Learn your way'}
              </p>
            </div>
            {compact ? (
              <a
                href={publicHref('#/courses', lang)}
                className="inline-flex min-h-[44px] items-center gap-1.5 font-bold text-primary-strong underline-offset-4 hover:underline"
              >
                <span>{lang === 'ar' ? 'عرض كل الكورسات' : 'View all courses'}</span>
                <IconArrowEnd size={16} />
              </a>
            ) : null}
          </div>

          {compact && onCompactGradeChange ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3">
              <div
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-elevated p-1"
                role="group"
                aria-label={lang === 'ar' ? 'تصفية الكورسات حسب الصف' : 'Filter courses by grade'}
              >
                {['', 'FIRST_SECONDARY', 'SECOND_SECONDARY'].map((value) => (
                  <button
                    key={value || 'all'}
                    className="min-h-[44px] rounded-lg px-4 py-1.5 text-sm font-bold text-muted transition-colors duration-150 hover:text-ink aria-pressed:bg-primary aria-pressed:font-extrabold aria-pressed:text-primary-ink"
                    type="button"
                    aria-pressed={compactGrade === value}
                    onClick={() => onCompactGradeChange(value)}
                  >
                    {value
                      ? gradeLabel(value, lang)
                      : lang === 'ar'
                        ? 'كل الكورسات'
                        : 'All courses'}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {subjects.length > 0 ? (
                  <FayqSelect
                    ariaLabel={t.subject}
                    size="sm"
                    className="min-w-[160px]"
                    value={subjectId}
                    onChange={setSubjectId}
                    options={[
                      { value: '', label: t.allSubjects },
                      ...subjects.map((s) => ({
                        value: s.id,
                        label: lang === 'ar' ? s.nameAr : s.nameEn,
                      })),
                    ]}
                  />
                ) : null}
                {teachers.length > 0 ? (
                  <FayqSelect
                    ariaLabel={t.teacher}
                    size="sm"
                    className="min-w-[160px]"
                    value={teacherId}
                    onChange={setTeacherId}
                    options={[
                      { value: '', label: t.allTeachers },
                      ...teachers.map((te) => ({
                        value: te.id,
                        label: lang === 'ar' ? te.nameAr : te.nameEn,
                      })),
                    ]}
                  />
                ) : null}
                {compactGrade || subjectId || teacherId ? (
                  <button
                    type="button"
                    onClick={() => {
                      onCompactGradeChange('');
                      setSubjectId('');
                      setTeacherId('');
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control border border-border-strong bg-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-primary-strong/60 hover:bg-interactive"
                  >
                    <IconClose size={15} />
                    <span>{lang === 'ar' ? 'مسح' : 'Clear'}</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {loading ? (
            <div
              className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6"
              aria-busy="true"
            >
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-2xl border border-border bg-surface p-3.5">
                  <div className="fayq-skeleton aspect-video w-full rounded-xl" />
                  <div className="fayq-skeleton mt-4 h-3 w-1/3 rounded-full" />
                  <div className="fayq-skeleton mt-2 h-5 w-3/4 rounded-full" />
                  <div className="fayq-skeleton mt-3 h-4 w-full rounded-full" />
                  <div className="fayq-skeleton mt-5 h-11 w-full rounded-xl" />
                </div>
              ))}
            </div>
          ) : null}

          {!compact && !loading ? (
            <div className="my-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p role="status" className="tabular-nums text-sm font-semibold text-muted">
                  {lang === 'ar'
                    ? `${filtered.length} من ${courses.length} كورس`
                    : `${filtered.length} of ${courses.length} courses`}
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <FayqSelect
                    id="catalog-sort"
                    ariaLabel={lang === 'ar' ? 'ترتيب الكورسات' : 'Sort courses'}
                    size="sm"
                    className="min-w-[165px]"
                    value={sortBy}
                    onChange={(v) => setSortBy(v as 'newest' | 'title' | 'price_asc')}
                    options={[
                      { value: 'newest', label: lang === 'ar' ? 'الأحدث' : 'Newest' },
                      { value: 'title', label: lang === 'ar' ? 'الاسم' : 'Title' },
                      { value: 'price_asc', label: lang === 'ar' ? 'السعر: الأقل أولاً' : 'Price: low to high' },
                    ]}
                  />
                  {hasActiveFilters ? (
                    <Button variant="secondary" size="sm" onClick={clearAllFilters}>
                      <IconClose size={15} />
                      <span>{lang === 'ar' ? 'مسح البحث والتصفية' : 'Clear search and filters'}</span>
                    </Button>
                  ) : null}
                </div>
              </div>
              {hasActiveFilters ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {grade ? (() => {
                    const label = gradeLabel(grade, lang);
                    return (
                      <button
                        type="button"
                        onClick={() => setGrade('')}
                        aria-label={lang === 'ar' ? `إزالة تصفية ${label}` : `Remove ${label} filter`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong hover:bg-interactive"
                      >
                        <span>{label}</span>
                        <IconClose size={12} />
                      </button>
                    );
                  })() : null}
                  {subjectId ? (() => {
                    const s = subjects.find((item) => item.id === subjectId);
                    const label = s ? (lang === 'ar' ? s.nameAr : s.nameEn) : subjectId;
                    return (
                      <button
                        type="button"
                        onClick={() => setSubjectId('')}
                        aria-label={lang === 'ar' ? `إزالة تصفية ${label}` : `Remove ${label} filter`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong hover:bg-interactive"
                      >
                        <span>{label}</span>
                        <IconClose size={12} />
                      </button>
                    );
                  })() : null}
                  {teacherId ? (() => {
                    const te = teachers.find((item) => item.id === teacherId);
                    const label = te ? (lang === 'ar' ? te.nameAr : te.nameEn) : teacherId;
                    return (
                      <button
                        type="button"
                        onClick={() => setTeacherId('')}
                        aria-label={lang === 'ar' ? `إزالة تصفية ${label}` : `Remove ${label} filter`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong hover:bg-interactive"
                      >
                        <span>{label}</span>
                        <IconClose size={12} />
                      </button>
                    );
                  })() : null}
                  {term ? (() => {
                    const label = lang === 'ar' ? `الترم ${term}` : `Term ${term}`;
                    return (
                      <button
                        type="button"
                        onClick={() => setTerm('')}
                        aria-label={lang === 'ar' ? `إزالة تصفية ${label}` : `Remove ${label} filter`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong hover:bg-interactive"
                      >
                        <span>{label}</span>
                        <IconClose size={12} />
                      </button>
                    );
                  })() : null}
                  {year ? (
                    <button
                      type="button"
                      onClick={() => setYear('')}
                      aria-label={lang === 'ar' ? `إزالة تصفية ${year}` : `Remove ${year} filter`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong hover:bg-interactive"
                    >
                      <span>{year}</span>
                      <IconClose size={12} />
                    </button>
                  ) : null}
                  {kind ? (() => {
                    const label = kindLabel(kind);
                    return (
                      <button
                        type="button"
                        onClick={() => setKind('')}
                        aria-label={lang === 'ar' ? `إزالة تصفية ${label}` : `Remove ${label} filter`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong hover:bg-interactive"
                      >
                        <span>{label}</span>
                        <IconClose size={12} />
                      </button>
                    );
                  })() : null}
                  {query.trim() ? (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label={
                        lang === 'ar'
                          ? `إزالة البحث عن ${query.trim()}`
                          : `Remove ${query.trim()} search filter`
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong hover:bg-interactive"
                    >
                      <span>“{query.trim()}”</span>
                      <IconClose size={12} />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {error !== null ? (
            <div className="mt-6 space-y-3">
              <Notice kind="error">{localizeCode(t, error)}</Notice>
              <Button variant="secondary" onClick={reload}>
                {t.retryLabel}
              </Button>
            </div>
          ) : null}

          {!loading && error === null && filtered.length === 0 ? (() => {
            const trimmedQuery = query.trim();
            const suggestion =
              !compact && trimmedQuery
                ? findClosestCourseSuggestion(trimmedQuery, [
                    ...courses.map((c) => (lang === 'ar' ? c.titleAr : c.titleEn)),
                    ...subjects.map((s) => (lang === 'ar' ? s.nameAr : s.nameEn)),
                  ])
                : null;
            const quickSubjects = !compact ? subjects.slice(0, 4) : [];
            return (
            <div className="mt-6 space-y-4">
              <EmptyState
                text={
                  compact && compactGrade
                    ? lang === 'ar'
                      ? 'لا توجد دورات متاحة لهذا الصف حاليًا. يمكنك عرض جميع الدورات.'
                      : 'No courses are available for this grade yet. You can view all courses.'
                    : compact
                      ? t.catalogEmpty
                      : hasActiveFilters
                        ? lang === 'ar'
                          ? 'لا توجد دورات مطابقة لبحثك. غيّر كلمات البحث أو أعد تعيين عوامل التصفية.'
                          : 'No matching courses. Change your search or clear the filters.'
                        : lang === 'ar'
                          ? 'لا توجد دورات مطابقة أو منشورة حاليًا. يمكنك إعادة تعيين التصفية أو تحديث القائمة.'
                          : 'No matching or published courses are available right now. Clear any filters or refresh the catalog.'
                }
                action={
                  suggestion ? (
                    <Button
                      variant="primary"
                      size="sm"
                      data-testid="catalog-did-you-mean"
                      onClick={() => setQuery(suggestion)}
                    >
                      {lang === 'ar' ? `هل تقصد «${suggestion}»؟` : `Did you mean "${suggestion}"?`}
                    </Button>
                  ) : compact && (compactGrade || subjectId || teacherId) && onCompactGradeChange ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        onCompactGradeChange('');
                        setSubjectId('');
                        setTeacherId('');
                      }}
                    >
                      {lang === 'ar' ? 'عرض جميع الدورات' : 'Show all courses'}
                    </Button>
                  ) : !compact ? (
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {hasActiveFilters ? (
                        <Button variant="primary" size="sm" onClick={clearAllFilters}>
                          <IconClose size={15} />
                          <span>{lang === 'ar' ? 'مسح البحث والتصفية' : 'Clear search and filters'}</span>
                        </Button>
                      ) : null}
                      <Button variant={hasActiveFilters ? 'secondary' : 'primary'} size="sm" onClick={reload}>
                        <span>{lang === 'ar' ? 'تحديث القائمة' : 'Refresh courses'}</span>
                      </Button>
                    </div>
                  ) : undefined
                }
              />
              {!compact && quickSubjects.length > 0 ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <span className="text-xs font-semibold text-muted">
                    {lang === 'ar' ? 'تصفح حسب المادة:' : 'Popular subjects:'}
                  </span>
                  {quickSubjects.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setSubjectId(s.id);
                      }}
                      className="inline-flex min-h-[36px] cursor-pointer items-center rounded-full border border-border bg-surface px-3 py-1 text-xs font-bold text-ink transition-colors hover:border-primary-strong hover:bg-interactive"
                    >
                      {lang === 'ar' ? s.nameAr : s.nameEn}
                    </button>
                  ))}
                </div>
              ) : null}
              {!compact && suggestion && hasActiveFilters ? (
                <div className="flex justify-center">
                  <Button variant="secondary" size="sm" onClick={clearAllFilters}>
                    <IconClose size={15} />
                    <span>{lang === 'ar' ? 'إعادة ضبط التصفية' : 'Reset filters'}</span>
                  </Button>
                </div>
              ) : null}
            </div>
            );
          })() : null}

          <PaginatedCollection
            id="public-courses"
            resetKey={JSON.stringify([query, grade, subjectId, teacherId, term, year, kind, compactGrade, sortBy])}
            className={`fayq-fade-in mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 ${
              !compact && sorted.length === 4 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'
            } lg:gap-6`}
          >
            {sorted.slice(0, compact ? 3 : sorted.length).map((c) => (
              <CourseCard
                key={c.id}
                course={c}
                lang={lang}
                compact={compact}
                owned={ownedCourseIds.has(c.id)}
              />
            ))}
          </PaginatedCollection>

          {!compact ? (
            <PackageCards
              grade={grade}
              subjectId={subjectId}
              teacherId={teacherId}
              term={term}
              year={year}
              query={query}
            />
          ) : null}
        </Container>
      </section>
    </>
  );
}

export function PublicCatalogPage({ onSelect }: { onSelect: (slug: string) => void }): JSX.Element {
  return (
    <main id="main">
      <PublicCatalogSections onSelect={onSelect} />
    </main>
  );
}
