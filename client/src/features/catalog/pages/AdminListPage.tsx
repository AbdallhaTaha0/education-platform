import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, useAuth } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { Field, adornedInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { Loading, Notice } from '../../../components/ui/Notice';
import { StatusBadge } from '../../../components/ui/Dialog';
import {
  IconClose,
  IconCourses,
  IconEdit,
  IconLock,
  IconPlus,
  IconSearch,
} from '../../../components/ui/Icons';
import { createAdminCourse, fetchAdminCourses } from '../api/client';
import type { AdminCourseSummary } from '../types/models';
import { CourseForm } from './CourseForm';
import { businessState } from '../../../components/ui/AdminNavigation';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { AdminTaxonomyPanels } from '../components/AdminTaxonomyPanels';
import { gradeLabel } from '../../academic/model';

function CourseStatusPill({ status, ar }: { status: string; ar: boolean }): JSX.Element {
  const text = businessState(status, ar);
  if (status === 'PUBLISHED') return <StatusBadge tone="success" text={text} />;
  if (status === 'PROCESSING') return <StatusBadge tone="pending" text={text} />;
  if (status === 'READY') return <StatusBadge tone="info" text={text} />;
  if (status === 'FAILED' || status === 'DELETION_FAILED') return <StatusBadge tone="error" text={text} />;
  if (status === 'ARCHIVED') {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 text-xs font-bold text-muted sm:text-sm"
        aria-label={text}
      >
        <IconLock size={14} />
        <span>{text}</span>
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-admin-border bg-admin-selected px-3 py-1 text-xs font-bold text-admin sm:text-sm"
      aria-label={text}
    >
      <IconEdit size={14} />
      <span>{text}</span>
    </span>
  );
}

export function AdminListPage({ go }: { go: (h: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const [courses, setCourses] = useState<AdminCourseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [mobileTaxonomyOpen, setMobileTaxonomyOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  const [grade, setGrade] = useState('');
  const [term, setTerm] = useState('');

  const filtered = courses.filter(
    (c) =>
      (!query || `${c.titleAr} ${c.titleEn} ${c.slug}`.toLowerCase().includes(query.toLowerCase())) &&
      (!state || c.status === state) &&
      (!grade || c.grade === grade) &&
      (!term || c.term === Number(term)),
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCourses(await fetchAdminCourses());
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === 'authenticated' && user?.role === 'ADMIN') void load();
  }, [status, user, load]);

  if (status === 'loading') {
    return (
      <Container>
        <Loading text={t.authChecking} />
      </Container>
    );
  }
  if (status === 'anonymous' || user === null) {
    return (
      <Container>
        <Card>
          <h1 className="text-2xl font-bold">{t.adminCatalogTitle}</h1>
          <Notice kind="info">{t.needLogin}</Notice>
        </Card>
      </Container>
    );
  }
  if (user.role !== 'ADMIN') {
    return (
      <Container>
        <Card>
          <h1 className="text-2xl font-bold">{t.forbiddenTitle}</h1>
          <Notice kind="error">{t.forbiddenBody}</Notice>
        </Card>
      </Container>
    );
  }

  async function submit(input: {
    slug: string;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
  }): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await createAdminCourse(input);
      await load();
      setCreating(false);
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const hasFilters = Boolean(query || state || grade || term);

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          {/* Structured Admin Catalog Header Toolbar */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 pb-5 text-start">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
                aria-hidden="true"
              >
                <IconCourses size={20} />
              </span>
              <div className="min-w-0 text-start">
                <h1 className="page-title text-ink">{t.adminCatalogTitle}</h1>
                <p className="mt-1.5 text-sm text-ink/75 sm:text-base">{t.adminCatalogBody}</p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <Button variant={creating ? 'secondary' : 'admin'} onClick={() => setCreating((v) => !v)}>
                {creating ? <IconClose size={16} /> : <IconPlus size={16} />}
                <span>{creating ? t.cancel : t.courseCreateTitle}</span>
              </Button>
            </div>
          </div>

          {error !== null ? (
            <div className="mt-4">
              <Notice kind="error">{localizeCode(t, error)}</Notice>
            </div>
          ) : null}

          {creating ? <CourseForm busy={busy} onSubmit={submit} /> : null}

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            <h2 className="section-title text-ink tabular-nums">
              {t.navCourses} ({filtered.length}/{courses.length})
            </h2>
            {hasFilters ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQuery('');
                  setState('');
                  setGrade('');
                  setTerm('');
                }}
              >
                <IconClose size={15} />
                <span>{ar ? 'مسح البحث والتصفية' : 'Clear search and filters'}</span>
              </Button>
            ) : null}
          </div>

          <div className="my-4 grid gap-3 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminSearchField value={query} onChange={setQuery} />
            {[
              [
                ar ? 'الحالة' : 'Status',
                state,
                setState,
                ['DRAFT', 'PROCESSING', 'READY', 'PUBLISHED', 'ARCHIVED'],
              ],
              [ar ? 'الصف' : 'Grade', grade, setGrade, ['FIRST_SECONDARY', 'SECOND_SECONDARY']],
              [ar ? 'الترم' : 'Term', term, setTerm, ['1', '2']],
            ].map(([labelText, value, setter, options], i) => (
              <label key={i} className="block text-start">
                <span className="mb-2 block text-sm font-semibold text-ink">
                  {labelText as string}
                </span>
                <FayqSelect
                  ariaLabel={labelText as string}
                  value={value as string}
                  onChange={(val) => (setter as (s: string) => void)(val)}
                  options={[
                    { value: '', label: ar ? 'الكل' : 'All' },
                    ...(options as string[]).map((s) => ({
                      value: s,
                      label:
                        i === 0
                          ? businessState(s, ar)
                          : i === 1
                            ? s === 'FIRST_SECONDARY'
                              ? ar
                                ? 'أولى ثانوي'
                                : 'First secondary'
                              : ar
                                ? 'تانية ثانوي'
                                : 'Second secondary'
                            : s,
                    })),
                  ]}
                />
              </label>
            ))}
          </div>

          {loading ? <Loading text={t.loading} /> : null}
          {!loading && filtered.length === 0 ? (
            <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-strong bg-surface/60 px-6 py-8 text-center">
              <span
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
                aria-hidden="true"
              >
                <IconCourses size={22} />
              </span>
              <div className="space-y-1">
                <p className="text-base font-extrabold text-ink">
                  {courses.length === 0
                    ? ar
                      ? 'لا توجد كورسات بعد'
                      : 'No courses yet'
                    : ar
                      ? 'لا توجد كورسات مطابقة'
                      : 'No matching courses'}
                </p>
                <p className="text-sm text-ink/75">
                  {courses.length === 0
                    ? ar
                      ? 'أنشئ أول كورس لتبدأ في إضافة الدروس والاختبارات.'
                      : 'Create your first course to start adding lessons and assessments.'
                    : ar
                      ? 'جرّب تعديل كلمات البحث أو مسح التصفية لعرض جميع الكورسات.'
                      : 'Try adjusting your search or clearing the active filters.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {hasFilters ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setState('');
                      setGrade('');
                      setTerm('');
                    }}
                  >
                    <IconClose size={15} />
                    <span>{ar ? 'مسح البحث والتصفية' : 'Clear search & filters'}</span>
                  </Button>
                ) : null}
                {courses.length === 0 ? (
                  <Button variant="admin" size="sm" onClick={() => setCreating(true)}>
                    <IconPlus size={15} />
                    <span>{t.courseCreateTitle}</span>
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          <PaginatedCollection
            id="admin-courses"
            resetKey={JSON.stringify([query, state, grade, term])}
            className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"
          >
            {filtered.map((c) => {
              const subjectName = c.subject ? (ar ? c.subject.nameAr : c.subject.nameEn) : null;
              const teacherName = c.teacher ? (ar ? c.teacher.nameAr : c.teacher.nameEn) : null;
              const pricePiastres = (c as AdminCourseSummary & { pricePiastres?: number | null }).pricePiastres;
              const priceText =
                typeof pricePiastres === 'number'
                  ? (pricePiastres / 100).toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })
                  : null;
              return (
                <Card
                  key={c.id}
                  className="flex flex-col gap-3 rounded-2xl border-border bg-surface !p-5 text-start transition-colors hover:border-admin-border"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="m-0 min-w-0 flex-1 text-lg font-extrabold leading-snug text-ink">
                      {ar ? c.titleAr : c.titleEn}
                    </h3>
                    <CourseStatusPill status={c.status} ar={ar} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
                    {priceText !== null ? (
                      <span className="inline-flex items-baseline gap-1 font-extrabold text-ink">
                        <span dir="ltr">{priceText}</span>
                        <span className="text-xs font-bold text-ink/75">{ar ? 'ج.م' : 'EGP'}</span>
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-ink/75">
                        {ar ? 'السعر غير محدد' : 'No price set'}
                      </span>
                    )}
                    {c.grade ? (
                      <span className="text-xs font-semibold text-ink/75">
                        · {gradeLabel(c.grade, lang)}
                        {c.term ? ` · ${ar ? 'ترم' : 'Term'} ${c.term}` : ''}
                      </span>
                    ) : null}
                  </div>

                  {subjectName || teacherName ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {subjectName ? (
                        <span className="inline-flex rounded-full border border-admin-border bg-admin-selected px-2.5 py-0.5 text-xs font-bold text-admin">
                          {subjectName}
                        </span>
                      ) : null}
                      {teacherName ? (
                        <span className="inline-flex rounded-full border border-border bg-elevated px-2.5 py-0.5 text-xs font-semibold text-ink">
                          {teacherName}
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  <p className="text-start">
                    <span className="font-mono text-xs text-ink/75" dir="ltr">
                      {c.slug}
                    </span>
                  </p>

                  <div className="mt-auto border-t border-border/60 pt-3">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => go(`#/admin/courses/${c.id}`)}
                    >
                      <IconEdit size={15} />
                      <span>{t.actionEdit}</span>
                    </Button>
                  </div>
                </Card>
              );
            })}
          </PaginatedCollection>

          <div className="mt-10 space-y-3 border-t border-border/70 pt-6">
            <div className="md:hidden">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-expanded={mobileTaxonomyOpen}
                onClick={() => setMobileTaxonomyOpen((v) => !v)}
              >
                <span>{ar ? (mobileTaxonomyOpen ? 'إخفاء المواد والمدرسين' : 'إدارة المواد والمدرسين') : mobileTaxonomyOpen ? 'Hide subjects & teachers' : 'Manage subjects & teachers'}</span>
              </Button>
            </div>
            <div className={mobileTaxonomyOpen ? '' : 'max-md:hidden'}>
              <AdminTaxonomyPanels onChanged={() => void load()} />
            </div>
          </div>
        </Container>
      </section>
    </main>
  );
}

export function AdminSearchField({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}): JSX.Element {
  const { lang } = useLang();
  return (
    <form onSubmit={(e: FormEvent) => e.preventDefault()} noValidate>
      <Field
        id="admin-search"
        label={lang === 'ar' ? 'ابحث باسم الكورس أو الرابط المختصر' : 'Search by name or slug'}
        startAdornment={<IconSearch size={18} />}
        className="!mb-0"
      >
        <input
          id="admin-search"
          dir="auto"
          className={adornedInputClassName()}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
    </form>
  );
}
