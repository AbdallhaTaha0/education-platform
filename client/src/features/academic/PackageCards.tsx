import { usePublicData } from '../../seo/publicData';
import { publicHref } from '../../seo/paths';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { IconArrowEnd, IconCheck, IconClock, IconPackage, IconUser } from '../../components/ui/Icons';
import { Notice, EmptyState } from '../../components/ui/Notice';
import { CourseGridSkeleton } from '../../components/ui/Skeletons';
import { Button } from '../../components/ui/Button';
import { PaginatedCollection } from '../../components/ui/Pagination';
import { useOwnedCourseIds } from '../catalog/hooks/useOwnedCourseIds';
import { CourseCover } from '../catalog/components/CourseCover';
import { formatEgp } from '../catalog/types/models';
import { displayDeadline, localizeTeachingMonth, resolvePublicSlots } from './model';
import { GradeBadge } from './GradeBadge';
import { packageHistory, publicPackages, type SchoolPackage } from './api';

export function PackageCards({
  grade = '',
  subjectId = '',
  teacherId = '',
  term = '',
  year = '',
  query = '',
}: {
  grade?: string;
  subjectId?: string;
  teacherId?: string;
  term?: string;
  year?: string;
  query?: string;
}): JSX.Element {
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const { status, user } = useAuth();
  const isStudent = status === 'authenticated' && user?.role === 'STUDENT';
  const ownedCourseIds = useOwnedCourseIds();
  const [ownedPackageIds, setOwnedPackageIds] = useState<ReadonlySet<string>>(() => new Set());
  const initial = usePublicData()?.packages;
  const [rows, setRows] = useState<SchoolPackage[]>(initial ?? []);
  const [loading, setLoading] = useState(initial === undefined);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!isStudent) {
      setOwnedPackageIds(new Set());
      return;
    }
    let live = true;
    const now = Date.now();
    void packageHistory()
      .then((purchases) => {
        if (!live) return;
        const ids = new Set<string>();
        for (const item of purchases) {
          if (Date.parse(item.endsAt) > now) ids.add(item.packageId);
        }
        setOwnedPackageIds(ids);
      })
      .catch(() => {
        if (live) setOwnedPackageIds(new Set());
      });
    return () => {
      live = false;
    };
  }, [isStudent, user?.id]);

  useEffect(() => {
    if (initial !== undefined && retry === 0) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    publicPackages()
      .then((data) => {
        if (live) setRows(data);
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [retry, initial]);

  const visible = rows.filter((p) => {
    const legacy = p.courses ?? [];
    return (
      (!query || `${p.titleAr} ${p.titleEn}`.toLowerCase().includes(query.toLowerCase())) &&
      (!grade || p.grade === grade || legacy.some((c) => c.grade === grade)) &&
      (!subjectId ||
        p.subject?.id === subjectId ||
        legacy.some((c) => c.subject?.id === subjectId)) &&
      (!teacherId ||
        p.teacher?.id === teacherId ||
        legacy.some((c) => c.teacher?.id === teacherId)) &&
      (!term || p.term === Number(term) || legacy.some((c) => c.term === Number(term))) &&
      (!year || p.academicYear === year || legacy.some((c) => c.academicYear === year))
    );
  });

  return (
    <section className="mt-12 border-t border-border pt-10 text-start" aria-labelledby="package-heading">
      <h2 id="package-heading" className="section-title text-ink">
        {ar ? 'باقة واحدة. ٣ دورات شهرية.' : 'One package. Three monthly courses.'}
      </h2>
      <p className="mt-2 text-sm text-muted sm:text-base">
        {ar
          ? 'الكورسات المنشورة تُفتح فورًا، والقادمة تُفتح تلقائيًا بمجرد نشرها، وتنتهي جميعها في موعد واحد واضح.'
          : 'Published courses unlock right away, upcoming ones unlock automatically on publish, and all end together.'}
      </p>
      {loading ? (
        <CourseGridSkeleton
          count={2}
          label={t.loading}
          className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6"
        />
      ) : failed ? (
        <div className="mt-4 space-y-3">
          <Notice kind="error">{ar ? 'تعذّر تحميل الباقات حاليًا.' : 'Could not load packages.'}</Notice>
          <Button variant="secondary" onClick={() => setRetry((v) => v + 1)}>
            {t.retryLabel}
          </Button>
        </div>
      ) : visible.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            text={ar ? 'لا توجد باقات مناسبة حاليًا.' : 'No matching packages available yet.'}
          />
        </div>
      ) : null}
      <PaginatedCollection
        id="public-packages"
        resetKey={JSON.stringify([query, grade, subjectId, teacherId, term, year])}
        className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3"
      >
        {!failed &&
          !loading &&
          visible.map((p) => {
            const slots = resolvePublicSlots(p);
            const hasSlots = Boolean(p.slots && p.slots.length > 0);
            const hasLegacy = Boolean(p.courses && p.courses.length > 0);
            const allCoursesOwned = hasSlots
              ? slots.every(
                  (s) =>
                    s.state === 'AVAILABLE' &&
                    Boolean(s.course) &&
                    ownedCourseIds.has(s.course!.id),
                )
              : hasLegacy
                ? p.courses!.every((c) => ownedCourseIds.has(c.id))
                : false;
            const owned = ownedPackageIds.has(p.id) || allCoursesOwned;
            const isPresale = p.presale === true || slots.some((s) => s.state === 'COMING_SOON');
            const metaLine = [
              p.subject ? (ar ? p.subject.nameAr : p.subject.nameEn) : null,
              p.teacher ? (ar ? p.teacher.nameAr : p.teacher.nameEn) : null,
            ]
              .filter(Boolean)
              .join(' - ');
            return (
              <Card
                key={p.id}
                className="group flex h-full flex-col gap-3 overflow-hidden rounded-2xl border-border bg-surface !p-4 text-start transition-[border-color,transform] duration-200 ease-[var(--ease-out)] hover:-translate-y-0.5 hover:border-primary-strong/60"
              >
                <div className="relative overflow-hidden rounded-xl">
                  <CourseCover
                    path={p.coverUrl}
                    title={ar ? p.titleAr : p.titleEn}
                    subtitle={p.subject ? (ar ? p.subject.nameAr : p.subject.nameEn) : null}
                  />
                  {p.grade ? (
                    <div className="pointer-events-none absolute start-2.5 top-2.5 max-w-[calc(100%-5.5rem)]">
                      <GradeBadge
                        grade={p.grade}
                        term={p.term}
                        lang={lang}
                        overlay
                        size="sm"
                      />
                    </div>
                  ) : null}
                  {owned ? (
                    <span className="pointer-events-none absolute end-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg border border-success-fg/40 bg-success-bg/95 px-2.5 py-1 text-xs font-extrabold text-success-fg shadow-rest backdrop-blur-md">
                      <IconCheck size={13} />
                      <span>{ar ? 'مشترك' : 'Owned'}</span>
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-field px-2.5 py-0.5 text-xs font-bold tabular-nums text-ink">
                    <IconPackage size={13} className="text-primary-strong" />
                    <span>
                      {ar
                        ? `${slots.length === 1 ? 'دورة واحدة' : slots.length === 2 ? 'دورتان' : `${slots.length || 3} شهور`} · دفعة واحدة`
                        : `${slots.length || 3} ${slots.length === 1 ? 'course' : 'months'} · One payment`}
                    </span>
                  </span>
                  {isPresale ? (
                    <span className="inline-flex items-center rounded-full border border-pending-fg/35 bg-pending-bg px-2.5 py-0.5 text-xs font-bold text-pending-fg">
                      {t.packagePresaleBadge}
                    </span>
                  ) : null}
                  {p.subject ? (
                    <span className="inline-flex items-center rounded-full border border-primary-strong/30 bg-selected px-2.5 py-0.5 text-xs font-bold text-primary-strong">
                      {ar ? p.subject.nameAr : p.subject.nameEn}
                    </span>
                  ) : null}
                  {p.teacher ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-elevated px-2.5 py-0.5 text-xs font-semibold text-ink">
                      <IconUser size={12} className="text-muted" />
                      <span>{ar ? p.teacher.nameAr : p.teacher.nameEn}</span>
                    </span>
                  ) : null}
                </div>
                <h3 className="text-balance text-xl font-extrabold leading-snug text-ink">
                  {ar ? p.titleAr : p.titleEn}
                </h3>
                <p className="text-pretty text-sm leading-relaxed text-muted">
                  {ar ? p.descriptionAr : p.descriptionEn}
                </p>
                <ol className="space-y-2 rounded-xl border border-border bg-field p-3.5 text-sm text-ink">
                  {slots.map((slot, idx) => {
                    const monthLabel =
                      localizeTeachingMonth(slot.teachingMonth, lang) ?? slot.teachingMonth;
                    const isAvailable = slot.state === 'AVAILABLE' && Boolean(slot.course);
                    return (
                      <li
                        key={slot.position}
                        className="flex items-start gap-2.5 leading-snug"
                        aria-disabled={!isAvailable || undefined}
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-elevated text-xs font-extrabold tabular-nums text-primary-strong"
                        >
                          {ar ? ['١', '٢', '٣'][idx] ?? idx + 1 : idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          {isAvailable && slot.course ? (
                            <>
                              <span className="block font-semibold">
                                {ar ? slot.course.titleAr : slot.course.titleEn}
                              </span>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                                {monthLabel ? <span className="text-muted">{monthLabel}</span> : null}
                                <span className="inline-flex rounded-full border border-success-fg/35 bg-success-bg px-2 py-0.5 text-[11px] font-bold text-success-fg">
                                  {t.packageSlotAvailable}
                                </span>
                              </div>
                            </>
                          ) : (
                            <>
                              <span className="block font-semibold text-ink">
                                {monthLabel || (ar ? `الشهر ${slot.position}` : `Month ${slot.position}`)}
                                {metaLine ? <span className="font-normal text-muted"> · {metaLine}</span> : null}
                              </span>
                              <span className="mt-0.5 inline-flex rounded-full border border-pending-fg/35 bg-pending-bg px-2 py-0.5 text-[11px] font-bold text-pending-fg">
                                {t.packageSlotComingSoonHint}
                              </span>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <div className="mt-auto space-y-3 border-t border-border pt-3.5 tabular-nums">
                  {owned ? (
                    <>
                      <p className="inline-flex items-center gap-1.5 text-xs font-bold text-success-fg">
                        <IconCheck size={14} />
                        <span>{ar ? 'اشتراكك نشط' : 'Active access'}</span>
                      </p>
                      <a
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                        href="#/dashboard"
                      >
                        <span>{ar ? 'افتح دوراتي' : 'Open my learning'}</span>
                        <IconArrowEnd size={16} />
                      </a>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-xl font-extrabold tabular-nums text-ink">
                          {formatEgp(p.pricePiastres, lang)}
                        </p>
                        <p className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-muted">
                          <IconClock size={14} className="shrink-0 text-muted" />
                          <span>
                            {t.validUntil}:{' '}
                            <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                              {displayDeadline(p.endsAt, lang)} ({ar ? 'بتوقيت القاهرة' : 'Cairo'})
                            </span>
                          </span>
                        </p>
                      </div>
                      {p.available ? (
                        <a
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                          href={publicHref(`#/package/${p.id}`, lang)}
                        >
                          <span>{ar ? 'تفاصيل الباقة والاشتراك' : 'Review package and subscribe'}</span>
                          <IconArrowEnd size={16} />
                        </a>
                      ) : (
                        <Notice kind="info">
                          {ar
                            ? 'هذه الباقة غير متاحة للشراء حاليًا.'
                            : 'This package is currently unavailable for purchase.'}
                        </Notice>
                      )}
                    </>
                  )}
                </div>
              </Card>
            );
          })}
      </PaginatedCollection>
    </section>
  );
}
