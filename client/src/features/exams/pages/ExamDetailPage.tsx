import { useEffect, useMemo, useState } from 'react';
import { ApiError, useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { usePublicData } from '../../../seo/publicData';
import { publicHref } from '../../../seo/paths';
import { Breadcrumb } from '../../../components/ui/Breadcrumb';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { textInputClassName } from '../../../components/ui/Field';
import { IconArrowEnd, IconArrowStart, IconCheck } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { GradeBadge } from '../../academic/GradeBadge';
import { formatEgp } from '../../catalog/types/models';
import { getPublicExamDetail, purchaseExam, startExam } from '../api';
import { ExamLeaderboardCard } from '../components/ExamLeaderboardCard';
import {
  IconAward,
  IconCalendar,
  IconCheckCircle,
  IconClock,
  IconCopy,
  IconListChecks,
  IconLock,
  IconShieldCheck,
  IconTrophy,
} from '../components/ExamIcons';
import type { PublicExamDetail } from '../types';

function formatFullDateTime(iso: string, ar: boolean): string {
  try {
    return new Intl.DateTimeFormat(ar ? 'ar-EG' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function splitCountdown(totalSeconds: number): { days: string; hours: string; minutes: string; seconds: string } {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    days: pad(days),
    hours: pad(hours),
    minutes: pad(minutes),
    seconds: pad(seconds),
  };
}

export function ExamDetailPage({ slug }: { slug: string }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string) => (ar ? a : e);
  const { status, user } = useAuth();
  const ssrData = usePublicData();
  const initialExam = ssrData?.page === 'exam-detail' && ssrData.exam?.slug === slug ? ssrData.exam : null;

  const [exam, setExam] = useState<PublicExamDetail | null>(initialExam);
  const [loading, setLoading] = useState(!initialExam);
  const [error, setError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState<number | null>(null);

  const load = async () => {
    setError('');
    try {
      const fresh = await getPublicExamDetail(slug);
      setExam(fresh);
      if (fresh.serverNow) {
        const srv = Date.parse(fresh.serverNow);
        if (Number.isFinite(srv)) {
          setClockOffsetMs(srv - Date.now());
        }
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        setError(label('الامتحان الشامل غير موجود أو غير منشور.', 'Comprehensive exam not found.'));
      } else {
        setError(label('تعذّر تحميل بيانات الامتحان.', 'Could not load exam details.'));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [slug, status, user?.id]);

  // Client-only live tick to avoid SSR hydration mismatches.
  useEffect(() => {
    setNowMs(Date.now() + clockOffsetMs);
    const id = setInterval(() => {
      setNowMs(Date.now() + clockOffsetMs);
    }, 1000);
    return () => clearInterval(id);
  }, [clockOffsetMs]);

  const countdown = useMemo(() => {
    if (!exam || nowMs === null) return null;
    const startMs = Date.parse(exam.startsAt);
    const endMs = Date.parse(exam.endsAt);
    if (nowMs < startMs) {
      return {
        label: label('يبدأ الامتحان خلال', 'Exam starts in'),
        seconds: Math.max(0, Math.floor((startMs - nowMs) / 1000)),
        phase: 'UPCOMING' as const,
      };
    }
    if (nowMs < endMs) {
      return {
        label: label('يُغلق الامتحان خلال', 'Exam window closes in'),
        seconds: Math.max(0, Math.floor((endMs - nowMs) / 1000)),
        phase: 'LIVE' as const,
      };
    }
    return {
      label: label('انتهى موعد الامتحان', 'Exam window ended'),
      seconds: 0,
      phase: 'ENDED' as const,
    };
  }, [exam, nowMs, ar]);

  async function handleCopyShareLink(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // Clipboard API unavailable in some contexts.
    }
  }

  async function handleStartOrResume(): Promise<void> {
    if (!exam || actionBusy) return;
    setActionBusy(true);
    setActionError('');
    try {
      const attempt = await startExam(exam.id);
      window.location.hash = `#/exam-take/${encodeURIComponent(exam.id)}?attempt=${encodeURIComponent(attempt.id)}`;
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : label('تعذّر بدء الامتحان.', 'Could not start exam.');
      setActionError(msg);
      await load();
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePurchase(): Promise<void> {
    if (!exam || actionBusy) return;
    setActionBusy(true);
    setActionError('');
    setActionSuccess('');
    try {
      await purchaseExam(exam.id, {
        idempotencyKey: `exam-buy-${exam.id}-${crypto.randomUUID().slice(0, 12)}`,
        ...(couponCode.trim() ? { couponCode: couponCode.trim() } : {}),
      });
      setActionSuccess(label('تم فتح الامتحان بنجاح! تقدر تبدأ دلوقتي.', 'Exam unlocked! You can start now.'));
      setCouponCode('');
      await load();
    } catch (e) {
      setActionError(
        e instanceof ApiError
          ? e.message
          : label('تعذّر إتمام الشراء. تأكد من رصيد محفظتك.', 'Purchase failed. Please check your wallet balance.'),
      );
    } finally {
      setActionBusy(false);
    }
  }

  if (loading) {
    return (
      <main id="main">
        <Container>
          <div className="py-12">
            <Loading text={label('جاري تحميل الامتحان الشامل…', 'Loading comprehensive exam…')} />
          </div>
        </Container>
      </main>
    );
  }

  if (error || !exam) {
    return (
      <main id="main">
        <Container>
          <div className="mx-auto max-w-2xl space-y-4 py-12">
            <Notice kind="error">{error || label('الامتحان غير موجود.', 'Exam not found.')}</Notice>
            <a
              href={publicHref('#/courses', lang)}
              className="inline-flex min-h-[44px] items-center gap-2 font-bold text-primary-strong hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <IconArrowStart size={16} />
              <span>{label('العودة للكورسات والامتحانات', 'Back to courses & exams')}</span>
            </a>
          </div>
        </Container>
      </main>
    );
  }

  const effectivePhase = countdown?.phase ?? exam.phase;
  const studentStatus = exam.studentStatus;
  const nextParam = encodeURIComponent(`#/exam/${exam.slug}`);
  const isPaid = exam.pricingMode === 'PAID' && exam.pricePiastres > 0;
  const parts = countdown && countdown.seconds > 0 ? splitCountdown(countdown.seconds) : null;
  const releaseLabel =
    exam.resultReleaseMode === 'IMMEDIATE'
      ? label('النتيجة تظهر فور التسليم (للأسئلة الموضوعية)', 'Instant results after submit (objective)')
      : exam.resultReleaseMode === 'AFTER_END'
        ? label('النتيجة تظهر بعد إغلاق نافذة الامتحان', 'Results release after exam window closes')
        : exam.resultsReleaseAt
          ? label(
              `النتيجة تظهر في ${formatFullDateTime(exam.resultsReleaseAt, ar)}`,
              `Results release on ${formatFullDateTime(exam.resultsReleaseAt, ar)}`,
            )
          : label('تظهر النتيجة في موعد يحدده الأدمن', 'Scheduled result release');

  const phaseBadgeCls =
    effectivePhase === 'LIVE'
      ? 'border-success-fg/35 bg-success-bg text-success-fg'
      : effectivePhase === 'UPCOMING'
        ? 'border-pending-fg/35 bg-pending-bg text-pending-fg'
        : 'border-border-strong bg-elevated text-muted';

  return (
    <main id="main" className="py-6 sm:py-10">
      <Container>
        <div className="space-y-6 text-start">
          {/* Top breadcrumb + Share action */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Breadcrumb
              className="mb-0"
              items={[
                { label: ar ? 'الرئيسية' : 'Home', href: '#/' },
                { label: ar ? 'الكورسات والامتحانات' : 'Courses & exams', href: '#/courses' },
                { label: ar ? exam.titleAr : exam.titleEn },
              ]}
            />

            <button
              type="button"
              onClick={handleCopyShareLink}
              className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-[background-color,border-color,color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                copied
                  ? 'border-success-fg/40 bg-success-bg text-success-fg'
                  : 'border-border bg-surface text-ink hover:border-primary-strong/60 hover:bg-elevated'
              }`}
            >
              {copied ? <IconCheck size={14} className="text-success-fg" /> : <IconCopy size={14} className="text-muted" />}
              <span role="status" aria-live="polite">
                {copied ? label('تم نسخ الرابط', 'Link copied') : label('نسخ رابط الامتحان', 'Copy exam link')}
              </span>
            </button>
          </div>

          {/* Asymmetric 2-column Desktop Layout */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
            {/* Main Column */}
            <div className="min-w-0 space-y-6">
              {/* Editorial Hero Card */}
              <article className="overflow-hidden rounded-2xl border border-border bg-surface shadow-rest">
                {exam.coverUrl ? (
                  <div className="relative aspect-[16/7] w-full overflow-hidden bg-player">
                    <img
                      src={exam.coverUrl}
                      alt={ar ? exam.titleAr : exam.titleEn}
                      className="h-full w-full object-cover"
                    />
                    <div
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-transparent to-transparent"
                      aria-hidden="true"
                    />
                  </div>
                ) : null}

                <div className="space-y-6 p-5 sm:p-8">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold ${phaseBadgeCls}`}>
                      {effectivePhase === 'LIVE' ? (
                        <span className="h-2 w-2 rounded-full bg-success-fg motion-safe:animate-pulse" aria-hidden="true" />
                      ) : null}
                      {effectivePhase === 'LIVE'
                        ? label('مفتوح الآن', 'Live now')
                        : effectivePhase === 'UPCOMING'
                          ? label('قريباً', 'Upcoming')
                          : label('انتهى', 'Ended')}
                    </span>
                    {exam.grade ? <GradeBadge grade={exam.grade} lang={lang} /> : null}
                    {exam.subject ? (
                      <span className="rounded-full border border-border bg-elevated px-3 py-1 text-xs font-bold text-ink">
                        {ar ? exam.subject.nameAr : exam.subject.nameEn}
                      </span>
                    ) : null}
                    {exam.teacher ? (
                      <span className="rounded-full border border-border bg-elevated/60 px-3 py-1 text-xs font-semibold text-muted">
                        {ar ? exam.teacher.nameAr : exam.teacher.nameEn}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <h1 className="text-2xl font-black leading-[1.15] tracking-tight text-ink sm:text-4xl">
                      {ar ? exam.titleAr : exam.titleEn}
                    </h1>
                    <p className="mt-3 max-w-prose whitespace-pre-wrap text-base leading-relaxed text-muted">
                      {ar ? exam.descriptionAr : exam.descriptionEn}
                    </p>
                  </div>

                  {/* Inline Telemetry Strip (hairline-divided, not boxed monotony) */}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-4 border-y border-border py-4">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-selected text-primary-strong">
                        <IconClock size={18} />
                      </span>
                      <div>
                        <p className="text-[11px] font-semibold text-muted">{label('المدة', 'Duration')}</p>
                        <p className="text-base font-extrabold tabular-nums text-ink">
                          {exam.durationMinutes} {label('دقيقة', 'min')}
                        </p>
                      </div>
                    </div>

                    <div className="hidden h-8 w-px bg-border sm:block" aria-hidden="true" />

                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-selected text-primary-strong">
                        <IconListChecks size={18} />
                      </span>
                      <div>
                        <p className="text-[11px] font-semibold text-muted">{label('الأسئلة', 'Questions')}</p>
                        <p className="text-base font-extrabold tabular-nums text-ink">{exam.questionCount}</p>
                      </div>
                    </div>

                    <div className="hidden h-8 w-px bg-border sm:block" aria-hidden="true" />

                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-selected text-primary-strong">
                        <IconTrophy size={18} />
                      </span>
                      <div>
                        <p className="text-[11px] font-semibold text-muted">{label('الدرجة الكلية', 'Total points')}</p>
                        <p className="text-base font-extrabold tabular-nums text-ink">{exam.totalPoints}</p>
                      </div>
                    </div>

                    <div className="hidden h-8 w-px bg-border sm:block" aria-hidden="true" />

                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-selected text-primary-strong">
                        <IconAward size={18} />
                      </span>
                      <div>
                        <p className="text-[11px] font-semibold text-muted">{label('المحاولات', 'Attempts')}</p>
                        <p className="text-base font-extrabold tabular-nums text-ink">{exam.maxAttempts}</p>
                      </div>
                    </div>
                  </div>

                  {/* Segmented Live Countdown */}
                  {countdown ? (
                    <div
                      className={`rounded-2xl border p-4 sm:p-5 ${
                        effectivePhase === 'LIVE'
                          ? 'border-primary-strong/35 bg-selected/60'
                          : effectivePhase === 'UPCOMING'
                            ? 'border-pending-fg/35 bg-pending-bg/50'
                            : 'border-border bg-elevated/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="flex items-center gap-2 text-sm font-extrabold text-ink">
                            <IconClock size={16} className="text-primary-strong" />
                            <span>{countdown.label}</span>
                          </p>
                          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                            <span className="inline-flex items-center gap-1.5">
                              <IconCalendar size={13} />
                              <strong className="text-ink">{label('يبدأ:', 'Opens:')}</strong>{' '}
                              <span className="tabular-nums">{formatFullDateTime(exam.startsAt, ar)}</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <IconCalendar size={13} />
                              <strong className="text-ink">{label('يُغلق:', 'Closes:')}</strong>{' '}
                              <span className="tabular-nums">{formatFullDateTime(exam.endsAt, ar)}</span>
                            </span>
                          </div>
                        </div>

                        {parts ? (
                          <div
                            dir="ltr"
                            className="flex items-center gap-2"
                            aria-live="off"
                            aria-label={`${countdown.label} ${parts.days}d ${parts.hours}h ${parts.minutes}m ${parts.seconds}s`}
                          >
                            {[
                              { val: parts.days, lbl: label('يوم', 'DAY') },
                              { val: parts.hours, lbl: label('ساعة', 'HRS') },
                              { val: parts.minutes, lbl: label('دقيقة', 'MIN') },
                              { val: parts.seconds, lbl: label('ثانية', 'SEC') },
                            ].map((unit) => (
                              <div
                                key={unit.lbl}
                                className="flex min-w-[54px] flex-col items-center rounded-xl border border-border-strong bg-surface px-2.5 py-2 shadow-rest"
                              >
                                <span className="font-mono text-xl font-black tabular-nums leading-none text-primary-strong">
                                  {unit.val}
                                </span>
                                <span className="mt-1 text-[10px] font-bold tracking-wide text-muted">
                                  {unit.lbl}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {/* Instructions */}
                  {(ar ? exam.instructionsAr : exam.instructionsEn) ? (
                    <div className="rounded-xl border border-border bg-elevated/60 p-4 sm:p-5">
                      <h2 className="text-sm font-extrabold text-ink">
                        {label('تعليمات الامتحان', 'Instructions')}
                      </h2>
                      <p className="mt-2 max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-muted">
                        {ar ? exam.instructionsAr : exam.instructionsEn}
                      </p>
                    </div>
                  ) : null}
                </div>
              </article>

              {/* Student Attempts History */}
              {studentStatus && studentStatus.attempts.length > 0 ? (
                <section className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-rest sm:p-6">
                  <h2 className="text-xl font-extrabold text-ink">
                    {label('محاولاتك ونتائجك', 'Your attempts & results')}
                  </h2>
                  <div className="space-y-3">
                    {studentStatus.attempts.map((a) => {
                      const pct = Math.max(0, Math.min(100, Math.round(a.scorePercent ?? 0)));
                      const barColor = pct >= 80 ? 'bg-success-fg' : pct >= 50 ? 'bg-primary' : 'bg-pending-fg';
                      return (
                        <div key={a.id} className="rounded-xl border border-border bg-elevated/50 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="font-extrabold text-ink">
                                {label(`المحاولة #${a.attemptNumber}`, `Attempt #${a.attemptNumber}`)}
                                {a.autoSubmitted ? (
                                  <span className="ms-2 rounded-full border border-pending-fg/35 bg-pending-bg px-2.5 py-0.5 text-[11px] font-bold text-pending-fg">
                                    {label('تسليم تلقائي', 'Auto-submitted')}
                                  </span>
                                ) : null}
                              </p>
                              {a.submittedAt ? (
                                <p className="mt-0.5 text-xs tabular-nums text-muted">
                                  {label('تم التسليم:', 'Submitted:')} {formatFullDateTime(a.submittedAt, ar)}
                                </p>
                              ) : null}
                            </div>
                            <div className="text-end">
                              {a.state === 'IN_PROGRESS' ? (
                                <span className="rounded-full border border-primary-strong/40 bg-selected px-3 py-1 text-xs font-bold text-primary-strong">
                                  {label('قيد الحل', 'In progress')}
                                </span>
                              ) : !a.resultsVisible ? (
                                <span className="rounded-full border border-pending-fg/35 bg-pending-bg px-3 py-1 text-xs font-bold text-pending-fg">
                                  {label(
                                    exam.resultReleaseMode === 'SCHEDULED' && exam.resultsReleaseAt
                                      ? `تظهر ${formatFullDateTime(exam.resultsReleaseAt, ar)}`
                                      : 'تظهر بعد إغلاق الامتحان',
                                    'Results locked until release',
                                  )}
                                </span>
                              ) : a.state === 'PENDING_REVIEW' ? (
                                <span className="rounded-full border border-pending-fg/35 bg-pending-bg px-3 py-1 text-xs font-bold text-pending-fg">
                                  {label('بانتظار تصحيح المقالي', 'Pending essay grading')}
                                </span>
                              ) : (
                                <div>
                                  <span className="text-2xl font-black tabular-nums text-success-fg">
                                    {a.scorePercent}%
                                  </span>
                                  <span className="ms-2 text-xs font-bold tabular-nums text-muted">
                                    ({a.earnedPoints}/{a.totalPoints})
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {a.resultsVisible && a.state !== 'IN_PROGRESS' && a.state !== 'PENDING_REVIEW' ? (
                            <div
                              className="mt-3 h-2 w-full overflow-hidden rounded-full bg-field"
                              role="progressbar"
                              aria-label={label(`النتيجة ${pct}%`, `Score ${pct}%`)}
                              aria-valuenow={pct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                            >
                              <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                            </div>
                          ) : null}

                          {a.resultsVisible && a.result && a.result.questions.length > 0 ? (
                            <details className="mt-3 rounded-xl border border-border bg-surface p-3">
                              <summary className="cursor-pointer text-xs font-extrabold text-primary-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                                {label('عرض تفاصيل التصحيح والشرح لكل سؤال', 'View per-question breakdown & explanations')}
                              </summary>
                              <div className="mt-3 space-y-2.5">
                                {a.result.questions.map((qr, qIdx) => (
                                  <div
                                    key={qr.questionId}
                                    className="rounded-lg border border-border/70 bg-elevated/40 p-3 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-bold tabular-nums text-ink">
                                        {label(`سؤال ${qIdx + 1}`, `Question ${qIdx + 1}`)}
                                      </span>
                                      <span
                                        dir={qr.pendingReview ? undefined : 'ltr'}
                                        className={`rounded-full border px-2.5 py-0.5 font-extrabold tabular-nums ${
                                          qr.pendingReview
                                            ? 'border-pending-fg/35 bg-pending-bg text-pending-fg'
                                            : qr.correct
                                              ? 'border-success-fg/35 bg-success-bg text-success-fg'
                                              : 'border-error-fg/35 bg-error-bg text-error-fg'
                                        }`}
                                      >
                                        {qr.pendingReview
                                          ? label('قيد المراجعة', 'Pending review')
                                          : `${qr.earnedPoints ?? 0} / ${qr.maxPoints}`}
                                      </span>
                                    </div>
                                    {(ar ? qr.explanationAr : qr.explanationEn) ? (
                                      <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-muted">
                                        <strong className="text-ink">{label('الشرح:', 'Explanation:')}</strong>{' '}
                                        {ar ? qr.explanationAr : qr.explanationEn}
                                      </p>
                                    ) : null}
                                    {(ar ? qr.feedbackAr : qr.feedbackEn) ? (
                                      <p className="mt-1.5 whitespace-pre-wrap rounded-md border border-primary-strong/25 bg-selected px-2.5 py-1.5 text-primary-strong">
                                        <strong>{label('ملاحظة المصحح:', 'Reviewer feedback:')}</strong>{' '}
                                        {ar ? qr.feedbackAr : qr.feedbackEn}
                                      </p>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            </details>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>

            {/* Sticky End-Side Action Card */}
            <aside className="lg:sticky lg:top-24">
              <div className="space-y-4 rounded-2xl border border-border-strong bg-surface p-5 shadow-lift">
                {/* Pricing / Access header */}
                <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <p className="text-xs font-semibold text-muted">
                      {label('رسوم الدخول', 'Exam access')}
                    </p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-ink">
                      {isPaid ? (
                        formatEgp(exam.pricePiastres, lang)
                      ) : exam.accessMode === 'LINKED_COURSES' || exam.accessMode === 'LINKED_PACKAGES' ? (
                        <span className="text-xl text-primary-strong">{label('لمشتركي الكورس', 'Subscribers')}</span>
                      ) : (
                        <span className="text-success-fg">{label('مجاني', 'Free')}</span>
                      )}
                    </p>
                    {isPaid && exam.accessMode === 'HYBRID' ? (
                      <p className="mt-1 text-xs font-bold text-success-fg">
                        {label('مجاني لمشتركي الكورس/الباقة المرتبطة', 'Free for linked subscribers')}
                      </p>
                    ) : null}
                  </div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-selected text-primary-strong">
                    {isPaid ? <IconLock size={20} /> : <IconAward size={20} />}
                  </span>
                </div>

                {actionError ? <Notice kind="error">{actionError}</Notice> : null}
                {actionSuccess ? <Notice kind="success">{actionSuccess}</Notice> : null}

                {/* Dynamic Action Body */}
                {status !== 'authenticated' ? (
                  <div className="space-y-3">
                    <p className="text-sm leading-relaxed text-muted">
                      {label(
                        'سجّل دخولك أو أنشئ حسابًا جديدًا لبدء الامتحان الشامل وحفظ درجتك.',
                        'Log in or create an account to take this exam and track your score.',
                      )}
                    </p>
                    <a
                      href={`#/register?next=${nextParam}`}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-ink no-underline shadow-rest transition-[background-color,transform,box-shadow] duration-[var(--duration-fast)] ease-[var(--ease-out)] hover:bg-primary-hover hover:shadow-lift active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      <span>{label('إنشاء حساب والبدء', 'Create account to start')}</span>
                      <IconArrowEnd size={16} />
                    </a>
                    <a
                      href={`#/login?next=${nextParam}`}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-elevated px-5 py-2.5 text-sm font-bold text-ink no-underline transition-colors hover:border-primary-strong hover:bg-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      {label('تسجيل الدخول', 'Log in')}
                    </a>
                  </div>
                ) : user?.role === 'ADMIN' ? (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-admin-border bg-admin-surface p-3.5 text-xs leading-relaxed text-muted">
                      {label(
                        'أنت تتصفح كمسؤول — يمكنك تعديل الامتحان أو تصحيح المقاليات أو تنزيل بوستر لوحة الشرف من لوحة الإدارة.',
                        'Viewing as Admin — edit this exam, grade essays, or download the Honor Roll poster in Admin.',
                      )}
                    </div>
                    <a
                      href="#/admin/exams"
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-admin px-4 py-2.5 text-sm font-bold text-admin-ink no-underline transition-colors hover:bg-admin-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      <span>{label('إدارة الامتحانات الشاملة', 'Manage exams')}</span>
                      <IconArrowEnd size={16} />
                    </a>
                  </div>
                ) : studentStatus ? (
                  <div className="space-y-3">
                    {studentStatus.activeAttemptId ? (
                      <Button
                        className="w-full"
                        disabled={actionBusy}
                        onClick={() =>
                          (window.location.hash = `#/exam-take/${encodeURIComponent(exam.id)}?attempt=${encodeURIComponent(studentStatus.activeAttemptId!)}`)
                        }
                      >
                        <span>{label('استكمل المحاولة الجارية', 'Resume exam now')}</span>
                        <IconArrowEnd size={17} />
                      </Button>
                    ) : !studentStatus.access.eligible ? (
                      <div className="space-y-3">
                        {studentStatus.access.reason === 'GRADE_REQUIRED' ? (
                          <>
                            <Notice kind="info">
                              {label(
                                'حدّد الصف الدراسي في ملفك الشخصي أولًا للتحقق من أهليتك.',
                                'Set your school year in your profile first to verify eligibility.',
                              )}
                            </Notice>
                            <a
                              href="#/account/profile"
                              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink no-underline hover:bg-primary-hover"
                            >
                              {label('تحديث الصف الدراسي', 'Update profile')}
                            </a>
                          </>
                        ) : studentStatus.access.reason === 'GRADE_MISMATCH' ? (
                          <Notice kind="error">
                            {label(
                              'هذا الامتحان مخصص لصف دراسي مختلف عن الصف المسجّل في حسابك.',
                              'This exam is restricted to a different grade than your account.',
                            )}
                          </Notice>
                        ) : studentStatus.access.reason === 'COURSE_SUBSCRIPTION_REQUIRED' ||
                          studentStatus.access.reason === 'PACKAGE_SUBSCRIPTION_REQUIRED' ? (
                          <div className="space-y-3">
                            <Notice kind="info">
                              {label(
                                'متاح فقط لمشتركي الكورس أو الباقة المرتبطة به.',
                                'Requires an active subscription to the linked course/package.',
                              )}
                            </Notice>
                            <div className="flex flex-col gap-2">
                              {exam.linkedCourses.map((c) => (
                                <a
                                  key={c.id}
                                  href={publicHref(`#/courses/${encodeURIComponent(c.slug)}`, lang)}
                                  className="inline-flex min-h-[42px] items-center justify-between rounded-xl border border-primary-strong/40 bg-elevated px-3.5 py-2 text-sm font-bold text-primary-strong no-underline hover:bg-selected"
                                >
                                  <span className="truncate">{ar ? c.titleAr : c.titleEn}</span>
                                  <IconArrowEnd size={15} />
                                </a>
                              ))}
                              {exam.linkedPackages.map((p) => (
                                <a
                                  key={p.id}
                                  href={publicHref(`#/package/${encodeURIComponent(p.id)}`, lang)}
                                  className="inline-flex min-h-[42px] items-center justify-between rounded-xl border border-primary-strong/40 bg-elevated px-3.5 py-2 text-sm font-bold text-primary-strong no-underline hover:bg-selected"
                                >
                                  <span className="truncate">{ar ? p.titleAr : p.titleEn}</span>
                                  <IconArrowEnd size={15} />
                                </a>
                              ))}
                            </div>
                          </div>
                        ) : studentStatus.access.reason === 'PAYMENT_REQUIRED' ? (
                          <div className="space-y-3">
                            <input
                              type="text"
                              dir="ltr"
                              value={couponCode}
                              onChange={(e) => setCouponCode(e.target.value)}
                              placeholder={label('كوبون خصم (اختياري)', 'Coupon code (optional)')}
                              aria-label={label('كوبون خصم', 'Coupon code')}
                              className={textInputClassName(false)}
                            />
                            <Button className="w-full" disabled={actionBusy} onClick={handlePurchase}>
                              {actionBusy
                                ? label('جاري الدفع…', 'Processing…')
                                : label('شراء وفتح الامتحان من المحفظة', 'Unlock with wallet')}
                            </Button>
                            <a
                              href="#/wallet/recharge"
                              className="block text-center text-xs font-bold text-primary-strong hover:underline"
                            >
                              {label('هل تحتاج شحن المحفظة؟ اشحن الآن', 'Need funds? Recharge wallet')}
                            </a>
                          </div>
                        ) : null}
                      </div>
                    ) : effectivePhase === 'UPCOMING' ? (
                      <Notice kind="info">
                        {label(
                          'أنت مؤهل! سيتاح زر البدء تلقائيًا فور حلول موعد البداية.',
                          'You are eligible! Start unlocks automatically when the exam opens.',
                        )}
                      </Notice>
                    ) : effectivePhase === 'LIVE' && studentStatus.remainingAttempts > 0 ? (
                      <Button className="w-full" disabled={actionBusy} onClick={handleStartOrResume}>
                        <span>
                          {actionBusy
                            ? label('جاري التحضير…', 'Starting…')
                            : label('ابدأ الامتحان الشامل الآن', 'Start exam now')}
                        </span>
                        <IconArrowEnd size={17} />
                      </Button>
                    ) : studentStatus.remainingAttempts === 0 ? (
                      <Notice kind="success">
                        <span className="inline-flex items-center gap-2">
                          <IconCheck size={16} />
                          {label('أتممت جميع محاولاتك المسموحة في هذا الامتحان.', 'All allowed attempts completed.')}
                        </span>
                      </Notice>
                    ) : (
                      <Notice kind="info">
                        {label('انتهت نافذة دخول هذا الامتحان.', 'The exam window has closed.')}
                      </Notice>
                    )}

                    {/* Remaining attempts footer */}
                    <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted">
                      <span>{label('المحاولات المتبقية', 'Remaining attempts')}</span>
                      <span dir="ltr" className="font-extrabold tabular-nums text-ink">
                        {studentStatus.remainingAttempts} / {exam.maxAttempts}
                      </span>
                    </div>
                  </div>
                ) : null}

                {/* Compact Exam Assurances Checklist */}
                <ul className="space-y-2 border-t border-border pt-4 text-xs text-muted">
                  <li className="flex items-center gap-2">
                    <IconCheckCircle size={14} className="text-success-fg" />
                    <span>{label('حفظ تلقائي مستمر أثناء الحل', 'Continuous autosave')}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <IconShieldCheck size={14} className="text-primary-strong" />
                    <span>{label('مؤقت متزامن مع السيرفر', 'Server-synced timer')}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <IconAward size={14} className="mt-0.5 text-primary-strong" />
                    <span>{releaseLabel}</span>
                  </li>
                </ul>
              </div>
            </aside>
          </div>

          {/* Public Leaderboard (only when Admin enabled it & results released) */}
          {exam.leaderboard ? <ExamLeaderboardCard leaderboard={exam.leaderboard} /> : null}
        </div>
      </Container>
    </main>
  );
}
