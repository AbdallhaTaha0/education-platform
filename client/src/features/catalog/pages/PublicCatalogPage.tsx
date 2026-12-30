import { publicHref } from '../../../seo/paths';
import { useLang, localizeCode } from '../../../i18n';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { PackageCards } from '../../academic/PackageCards';
import { ExamCards } from '../../exams/components/ExamCards';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { IconArrowEnd } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { usePublicCourses } from '../hooks/usePublicCourses';
import { useOwnedCourseIds } from '../hooks/useOwnedCourseIds';
import { CourseCard } from '../components/CourseCard';
import { CatalogFilterBar } from '../components/CatalogFilterBar';
import { useCatalogFilters } from './public-catalog/useCatalogFilters';
import { CompactCatalogToolbar } from './public-catalog/CompactCatalogToolbar';
import { ActiveFilterChips } from './public-catalog/ActiveFilterChips';
import { CatalogEmptyState } from './public-catalog/CatalogEmptyState';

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
  const f = useCatalogFilters({ courses, compact, compactGrade, lang });
  const Heading = compact ? 'h1' : 'h2';

  return (
    <>
      {!compact ? (
        <CatalogFilterBar
          subjects={f.subjects}
          teachers={f.teachers}
          years={f.availableYears}
          grade={f.grade}
          subjectId={f.subjectId}
          teacherId={f.teacherId}
          term={f.term}
          year={f.year}
          kind={f.kind}
          query={f.query}
          onGradeChange={f.setGrade}
          onSubjectChange={f.setSubjectId}
          onTeacherChange={f.setTeacherId}
          onTermChange={f.setTerm}
          onYearChange={f.setYear}
          onKindChange={f.setKind}
          onQueryChange={f.setQuery}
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
            {!compact ? (
              <nav
                aria-label={lang === 'ar' ? 'التنقل داخل الصفحة' : 'Jump to section'}
                className="flex flex-wrap items-center gap-2"
              >
                {[
                  { id: 'catalog-title', label: lang === 'ar' ? 'الكورسات' : 'Courses', accent: false },
                  { id: 'package-heading', label: lang === 'ar' ? 'الباقات' : 'Packages', accent: false },
                  { id: 'comprehensive-exams-section', label: lang === 'ar' ? 'الامتحانات الشاملة' : 'Comprehensive Exams', accent: true },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      const el = document.getElementById(item.id);
                      if (!el) return;
                      const reduce =
                        typeof window !== 'undefined' &&
                        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
                    }}
                    className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-[background-color,border-color,color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                      item.accent
                        ? 'border-primary-strong/50 bg-selected text-primary-strong hover:border-primary-strong hover:bg-primary/15'
                        : 'border-border bg-surface text-ink hover:border-primary-strong/60 hover:bg-elevated hover:text-primary-strong'
                    }`}
                  >
                    {item.accent ? (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-primary-strong"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
            ) : null}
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
            <CompactCatalogToolbar
              compactGrade={compactGrade}
              onCompactGradeChange={onCompactGradeChange}
              subjects={f.subjects}
              teachers={f.teachers}
              subjectId={f.subjectId}
              teacherId={f.teacherId}
              onSubjectChange={f.setSubjectId}
              onTeacherChange={f.setTeacherId}
              lang={lang}
              t={t}
            />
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
            <ActiveFilterChips
              filteredCount={f.filtered.length}
              totalCount={courses.length}
              sortBy={f.sortBy}
              onSortChange={f.setSortBy}
              hasActiveFilters={f.hasActiveFilters}
              onClearAll={f.clearAllFilters}
              subjects={f.subjects}
              teachers={f.teachers}
              grade={f.grade}
              subjectId={f.subjectId}
              teacherId={f.teacherId}
              term={f.term}
              year={f.year}
              kind={f.kind}
              query={f.query}
              onClearGrade={() => f.setGrade('')}
              onClearSubject={() => f.setSubjectId('')}
              onClearTeacher={() => f.setTeacherId('')}
              onClearTerm={() => f.setTerm('')}
              onClearYear={() => f.setYear('')}
              onClearKind={() => f.setKind('')}
              onClearQuery={() => f.setQuery('')}
              lang={lang}
            />
          ) : null}

          {error !== null ? (
            <div className="mt-6 space-y-3">
              <Notice kind="error">{localizeCode(t, error)}</Notice>
              <Button variant="secondary" onClick={reload}>
                {t.retryLabel}
              </Button>
            </div>
          ) : null}

          {!loading && error === null && f.filtered.length === 0 ? (
            <CatalogEmptyState
              compact={compact}
              compactGrade={compactGrade}
              hasActiveFilters={f.hasActiveFilters}
              query={f.query}
              courses={courses}
              subjects={f.subjects}
              subjectId={f.subjectId}
              teacherId={f.teacherId}
              onCompactGradeChange={onCompactGradeChange}
              onSetQuery={f.setQuery}
              onSelectSubject={f.setSubjectId}
              onClearTeacher={() => f.setTeacherId('')}
              onClearAll={f.clearAllFilters}
              onReload={reload}
              lang={lang}
              t={t}
            />
          ) : null}

          <PaginatedCollection
            id="public-courses"
            resetKey={JSON.stringify([
              f.query,
              f.grade,
              f.subjectId,
              f.teacherId,
              f.term,
              f.year,
              f.kind,
              compactGrade,
              f.sortBy,
            ])}
            className={`fayq-fade-in mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 ${
              !compact && f.sorted.length === 4 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'
            } lg:gap-6`}
          >
            {f.sorted.slice(0, compact ? 3 : f.sorted.length).map((c) => (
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
            <>
              <PackageCards
                grade={f.grade}
                subjectId={f.subjectId}
                teacherId={f.teacherId}
                term={f.term}
                year={f.year}
                query={f.query}
              />
              <ExamCards
                grade={f.grade}
                subjectId={f.subjectId}
                teacherId={f.teacherId}
                term={f.term}
                year={f.year}
                query={f.query}
              />
            </>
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
