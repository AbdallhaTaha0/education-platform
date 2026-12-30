import { useEffect, useState } from 'react';
import { usePublicData } from '../../../seo/publicData';
import { publicHref } from '../../../seo/paths';
import { useLang } from '../../../i18n';
import { IconArrowEnd, IconUser } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { CourseGridSkeleton } from '../../../components/ui/Skeletons';
import { Button } from '../../../components/ui/Button';
import { GradeBadge } from '../../academic/GradeBadge';
import { formatEgp } from '../../catalog/types/models';
import { listPublicExams } from '../api';
import type { PublicExam } from '../types';
import {
  IconAward,
  IconCalendar,
  IconClock,
  IconListChecks,
  IconTrophy,
} from './ExamIcons';

function formatPhaseBadge(phase: PublicExam['phase'], ar: boolean): { text: string; cls: string; dot: boolean } {
  if (phase === 'LIVE') {
    return {
      text: ar ? 'مفتوح الآن' : 'Live now',
      cls: 'bg-success-bg text-success-fg border border-success-fg/35',
      dot: true,
    };
  }
  if (phase === 'UPCOMING') {
    return {
      text: ar ? 'قريباً' : 'Upcoming',
      cls: 'bg-pending-bg text-pending-fg border border-pending-fg/35',
      dot: false,
    };
  }
  return {
    text: ar ? 'انتهى' : 'Ended',
    cls: 'bg-elevated text-muted border border-border-strong',
    dot: false,
  };
}

function formatDateTime(iso: string, ar: boolean): string {
  try {
    return new Intl.DateTimeFormat(ar ? 'ar-EG' : 'en-GB', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ExamCards({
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
  const initial = usePublicData()?.exams;
  const [rows, setRows] = useState<PublicExam[]>(initial ?? []);
  const [loading, setLoading] = useState(initial === undefined);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (initial !== undefined && retry === 0) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    listPublicExams()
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
  }, [initial, retry]);

  const q = query.trim().toLowerCase();
  const visible = rows.filter((ex) => {
    if (q && !`${ex.titleAr} ${ex.titleEn} ${ex.descriptionAr} ${ex.descriptionEn}`.toLowerCase().includes(q)) {
      return false;
    }
    if (grade && ex.grade && ex.grade !== grade) return false;
    if (subjectId && ex.subject?.id !== subjectId) return false;
    if (teacherId && ex.teacher?.id !== teacherId) return false;
    if (term && ex.term !== Number(term)) return false;
    if (year && ex.academicYear && ex.academicYear !== year) return false;
    return true;
  });

  if (!loading && !failed && visible.length === 0 && rows.length === 0) {
    return <></>;
  }

  return (
    <section
      id="comprehensive-exams-section"
      className="mt-14 scroll-mt-24 border-t border-border pt-10 text-start"
      aria-labelledby="comprehensive-exams-heading"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-primary-strong">
            <IconAward size={14} />
            <span>{ar ? 'اختبارات تقييمية شاملة' : 'Comprehensive Assessments'}</span>
          </p>
          <h2 id="comprehensive-exams-heading" className="section-title mt-1 text-ink">
            {ar ? 'الامتحانات الشاملة' : 'Comprehensive Exams'}
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-muted sm:text-base">
            {ar
              ? 'امتحانات شاملة بموعد ومؤقت زمني يحاكي الامتحان الحقيقي وتصحيح فوري.'
              : 'Scheduled exams with real timers, instant scoring, and detailed feedback.'}
          </p>
        </div>
        {!loading && !failed && visible.length > 0 ? (
          <span className="inline-flex min-h-[34px] items-center rounded-full border border-border bg-surface px-3.5 text-xs font-bold tabular-nums text-muted">
            {visible.length}{' '}
            {ar ? (visible.length === 1 ? 'امتحان' : 'امتحانات') : visible.length === 1 ? 'exam' : 'exams'}
          </span>
        ) : null}
      </div>

      {loading ? (
        <CourseGridSkeleton count={2} label={t.loading} />
      ) : failed ? (
        <div className="mt-6 space-y-3">
          <Notice kind="error">
            {ar ? 'تعذّر تحميل الامتحانات الشاملة حاليًا.' : 'Could not load comprehensive exams.'}
          </Notice>
          <Button variant="secondary" onClick={() => setRetry((v) => v + 1)}>
            {t.retryLabel}
          </Button>
        </div>
      ) : visible.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center text-sm text-muted">
          {ar ? 'لا توجد امتحانات شاملة مطابقة للتصفية الحالية.' : 'No comprehensive exams match the current filters.'}
        </p>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {visible.map((ex) => {
            const phaseBadge = formatPhaseBadge(ex.phase, ar);
            const isPaid = ex.pricingMode === 'PAID' && ex.pricePiastres > 0;
            const meta = [
              ex.subject ? (ar ? ex.subject.nameAr : ex.subject.nameEn) : null,
              ex.teacher ? (ar ? ex.teacher.nameAr : ex.teacher.nameEn) : null,
            ]
              .filter(Boolean)
              .join(' · ');
            const examUrl = publicHref(`#/exam/${encodeURIComponent(ex.slug)}`, lang);
            const priceLabel = isPaid
              ? formatEgp(ex.pricePiastres, lang)
              : ex.accessMode === 'LINKED_COURSES' || ex.accessMode === 'LINKED_PACKAGES'
                ? ar
                  ? 'للمشتركين'
                  : 'Subscribers'
                : ar
                  ? 'مجاني'
                  : 'Free';

            return (
              <article
                key={ex.id}
                className="group flex h-full flex-col rounded-2xl border border-border bg-surface p-3.5 shadow-rest transition-[border-color,transform,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:border-primary-strong/60 hover:shadow-lift"
              >
                {/* 16:9 visual header matching CourseCard */}
                <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-player">
                  {ex.coverUrl ? (
                    <>
                      <img
                        src={ex.coverUrl}
                        alt={ar ? ex.titleAr : ex.titleEn}
                        className="h-full w-full object-cover transition-transform duration-300 ease-[var(--ease-out)] group-hover:scale-[1.03]"
                        loading="lazy"
                      />
                      <div
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-player/80 via-player/20 to-transparent"
                        aria-hidden="true"
                      />
                    </>
                  ) : (
                    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-player p-4 text-center">
                      {/* Subtle obsidian/cyan radial glow */}
                      <div
                        className="pointer-events-none absolute inset-0 opacity-60"
                        style={{
                          backgroundImage:
                            'radial-gradient(circle at 80% 20%, color-mix(in srgb, var(--fayq-cyan) 22%, transparent), transparent 55%), radial-gradient(circle at 18% 85%, color-mix(in srgb, var(--fayq-cyan) 12%, transparent), transparent 50%)',
                        }}
                        aria-hidden="true"
                      />
                      <div
                        className="pointer-events-none absolute inset-0 opacity-[0.07]"
                        style={{
                          backgroundImage:
                            'linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)',
                          backgroundSize: '28px 28px',
                        }}
                        aria-hidden="true"
                      />
                      <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-brand/35 bg-cyan-brand/10 text-cyan-brand shadow-rest">
                        <IconAward size={26} />
                      </div>
                      <p className="relative mt-2.5 text-xs font-extrabold tracking-wide text-player-text/90">
                        {ex.subject
                          ? ar
                            ? ex.subject.nameAr
                            : ex.subject.nameEn
                          : ar
                            ? 'امتحان شامل'
                            : 'Comprehensive Exam'}
                      </p>
                      <p className="relative mt-0.5 text-[11px] font-medium tabular-nums text-player-muted">
                        {ex.durationMinutes} {ar ? 'دقيقة' : 'min'} · {ex.questionCount}{' '}
                        {ar ? 'سؤال' : 'Q'}
                      </p>
                    </div>
                  )}

                  {/* Top-start status pill */}
                  <span
                    className={`absolute start-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold backdrop-blur-sm ${phaseBadge.cls}`}
                  >
                    {phaseBadge.dot ? (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-success-fg motion-safe:animate-pulse"
                        aria-hidden="true"
                      />
                    ) : null}
                    {phaseBadge.text}
                  </span>

                  {/* Top-end price/access pill */}
                  <span
                    className={`absolute end-2.5 top-2.5 inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular-nums backdrop-blur-sm ${
                      isPaid
                        ? 'border border-player-border bg-player/85 text-player-text'
                        : 'bg-primary text-primary-ink'
                    }`}
                  >
                    {priceLabel}
                  </span>
                </div>

                {/* Body */}
                <div className="flex flex-1 flex-col gap-3 px-1.5 pb-1 pt-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {ex.grade ? <GradeBadge grade={ex.grade} lang={lang} /> : null}
                    {ex.accessMode === 'HYBRID' && isPaid ? (
                      <span className="rounded-full bg-success-bg px-2 py-0.5 text-[11px] font-bold text-success-fg">
                        {ar ? 'مجاني للمشتركين' : 'Free for subscribers'}
                      </span>
                    ) : null}
                  </div>

                  <div className="space-y-1">
                    <h3 className="line-clamp-2 text-[17px] font-extrabold leading-snug text-ink">
                      {ar ? ex.titleAr : ex.titleEn}
                    </h3>
                    {meta ? (
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-strong">
                        <IconUser size={13} />
                        <span className="truncate">{meta}</span>
                      </p>
                    ) : null}
                    <p className="line-clamp-2 text-sm leading-relaxed text-muted">
                      {ar ? ex.descriptionAr : ex.descriptionEn}
                    </p>
                  </div>

                  {/* Clean typographic metadata row (reduced pill clutter) */}
                  <div className="mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-muted tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <IconClock size={13} className="text-primary-strong" />
                      {ex.durationMinutes} {ar ? 'دقيقة' : 'min'}
                    </span>
                    <span aria-hidden="true" className="text-border-strong">·</span>
                    <span className="inline-flex items-center gap-1">
                      <IconListChecks size={13} className="text-primary-strong" />
                      {ex.questionCount} {ar ? 'سؤال' : 'Q'}
                    </span>
                    <span aria-hidden="true" className="text-border-strong">·</span>
                    <span className="inline-flex items-center gap-1">
                      <IconTrophy size={13} className="text-primary-strong" />
                      {ex.totalPoints} {ar ? 'درجة' : 'pts'}
                    </span>
                  </div>

                  {/* Structured 2-column schedule strip */}
                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-border/80 bg-elevated/70 px-3 py-2 text-[11px]">
                    <div className="min-w-0">
                      <span className="flex items-center gap-1 font-semibold text-muted">
                        <IconCalendar size={11} />
                        {ar ? 'يبدأ' : 'Starts'}
                      </span>
                      <span className="mt-0.5 block truncate font-bold tabular-nums text-ink">
                        {formatDateTime(ex.startsAt, ar)}
                      </span>
                    </div>
                    <div className="min-w-0 border-s border-border/80 ps-2">
                      <span className="flex items-center gap-1 font-semibold text-muted">
                        <IconCalendar size={11} />
                        {ar ? 'يُغلق' : 'Ends'}
                      </span>
                      <span className="mt-0.5 block truncate font-bold tabular-nums text-ink">
                        {formatDateTime(ex.endsAt, ar)}
                      </span>
                    </div>
                  </div>

                  {/* Full-width primary CTA matching CourseCard */}
                  <a
                    href={examUrl}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-ink no-underline shadow-rest transition-[background-color,transform,box-shadow] duration-[var(--duration-fast)] ease-[var(--ease-out)] hover:bg-primary-hover hover:shadow-lift active:scale-[0.97] active:bg-primary-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    <span>
                      {ex.phase === 'LIVE'
                        ? ar
                          ? 'ابدأ الامتحان الآن'
                          : 'Start exam now'
                        : ex.phase === 'UPCOMING'
                          ? ar
                            ? 'التفاصيل والموعد'
                            : 'Details & schedule'
                          : ar
                            ? 'عرض التفاصيل والنتائج'
                            : 'View details & results'}
                    </span>
                    <IconArrowEnd size={16} />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
