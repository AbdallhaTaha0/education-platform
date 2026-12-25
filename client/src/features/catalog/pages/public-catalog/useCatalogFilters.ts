import { useEffect, useState } from 'react';
import { usePublicData } from '../../../../seo/publicData';
import { fetchPublicSubjects, fetchPublicTeachers } from '../../api/client';
import type { PublicCourse, PublicSubject, PublicTeacher } from '../../types/models';
import type { Lang } from '../../../../i18n';

export type CatalogSortOption = 'newest' | 'title' | 'price_asc';

interface UseCatalogFiltersOptions {
  courses: PublicCourse[];
  compact: boolean;
  compactGrade: string;
  lang: Lang;
}

export function useCatalogFilters({
  courses,
  compact,
  compactGrade,
  lang,
}: UseCatalogFiltersOptions) {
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
  const [sortBy, setSortBy] = useState<CatalogSortOption>('newest');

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
          const ap =
            a.plans.length > 0
              ? Math.min(...a.plans.map((p) => p.currentPricePiastres))
              : Number.POSITIVE_INFINITY;
          const bp =
            b.plans.length > 0
              ? Math.min(...b.plans.map((p) => p.currentPricePiastres))
              : Number.POSITIVE_INFINITY;
          return ap - bp;
        }
        const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0;
        const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0;
        return bTime - aTime;
      });

  function clearAllFilters(): void {
    setQuery('');
    setGrade('');
    setSubjectId('');
    setTeacherId('');
    setTerm('');
    setYear('');
    setKind('');
  }

  return {
    subjects,
    teachers,
    grade,
    setGrade,
    subjectId,
    setSubjectId,
    teacherId,
    setTeacherId,
    term,
    setTerm,
    year,
    setYear,
    kind,
    setKind,
    query,
    setQuery,
    sortBy,
    setSortBy,
    availableYears,
    hasActiveFilters,
    filtered,
    sorted,
    clearAllFilters,
  };
}
