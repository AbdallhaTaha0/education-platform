/** Protected course learning page (M5): outline + player + expiry states. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../../auth';
import { Container } from '../../../components/ui/Card';
import {
  IconAlert,
  IconArrowEnd,
  IconArrowStart,
  IconBook,
  IconCheck,
  IconClock,
  IconClose,
  IconCourses,
  IconLock,
  IconPlay,
} from '../../../components/ui/Icons';
import { useLang, useTranslate } from '../../../i18n';
import { useOutline, usePlayback } from '../hooks/useLearning';
import { ErrorBlock, LoadingBlock, RenewalRequired, SignInRequired, formatDate } from '../components/Learning';
import { DashLessonPlayer } from '../player/Player';
import { clear as clearSession } from '../player/session';
import { LessonAssessments } from '../../assessments/LessonAssessments';
import { CoursePlan, useLearningLabels } from '../components/CoursePlan';
import { LessonNotes } from '../components/LessonNotes';
import { ResourcesPanel } from '../materials/LessonMaterials';
import { useLessonMaterials } from '../materials/useLessonMaterials';
import { formatClock, formatDuration } from '../materials/duration';
import { OwnSessionRecovery } from '../sessions/OwnSessionRecovery';
import { Button } from '../../../components/ui/Button';
import { useModalKeyboard } from '../../../components/ui/useModalKeyboard';
import { scrollSmoothIfAllowed } from '../../../utils/scroll';
import { selectedLessonHash } from '../lessonLocation';

export interface CourseLearningPageProps {
  courseSlug: string;
  onRenew: (courseSlug: string) => void;
  initialLessonId?: string | null;
  autoResume?: boolean;
}

export function CourseLearningPage({
  courseSlug,
  onRenew,
  initialLessonId,
  autoResume = false,
}: CourseLearningPageProps): JSX.Element {
  const t = useTranslate();
  const { lang } = useLang();
  const { user } = useAuth();
  const { data, loading, errorCode, reload } = useOutline(courseSlug);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(initialLessonId ?? null);
  // No outline reload on progress: a reload would put the page into its loading
  // state and unmount the player mid-lesson.
  const playback = usePlayback(courseSlug);
  const resumeRequested = useRef(false);
  const timeGetterRef = useRef<() => number>(() => 0);
  const [seekRequest, setSeekRequest] = useState<{ id: number; seconds: number } | null>(null);

  // Progress written during this visit is merged over the fetched outline, so
  // the row ticks over without a refetch.
  const sections = useMemo(() => {
    if (data === null) return null;
    const live = playback.progress;
    if (Object.keys(live).length === 0) return data.sections;
    return data.sections.map((section) => ({
      ...section,
      lessons: section.lessons.map((lesson) => {
        const saved = live[lesson.lessonId];
        if (saved === undefined) return lesson;
        return {
          ...lesson,
          completed: saved.completed,
          resumePositionSeconds: saved.completed ? 0 : saved.positionSeconds,
          durationSeconds: lesson.durationSeconds ?? saved.durationSeconds,
        };
      }),
    }));
  }, [data, playback.progress]);

  const labels = useLearningLabels();

  // Default selection: the trusted "continue" target, never a guessed id.
  useEffect(() => {
    if (sections === null) return;
    const firstPlayable =
      sections
        .flatMap((s) => s.lessons)
        .find((l) => l.playable && !l.completed && l.resumePositionSeconds > 0) ??
      sections.flatMap((s) => s.lessons).find((l) => l.playable && !l.completed) ??
      sections.flatMap((s) => s.lessons).find((l) => l.playable) ??
      null;
    setSelectedLessonId((current) =>
      sections.some((s) => s.lessons.some((l) => l.lessonId === current && l.playable))
        ? current
        : (firstPlayable?.lessonId ?? null),
    );
  }, [sections]);

  useEffect(() => {
    if (!selectedLessonId || !sections?.some((section) => section.lessons.some((lesson) => lesson.lessonId === selectedLessonId && lesson.playable))) return;
    const next = selectedLessonHash(window.location.hash, selectedLessonId);
    if (next && next !== window.location.hash) {
      // Updating the address must not remount or restart the current player.
      window.history.replaceState(window.history.state, '', next);
    }
  }, [selectedLessonId, sections]);

  useEffect(() => {
    if (!initialLessonId || !sections) return;
    const match = sections
      .flatMap((section) => section.lessons)
      .find((lesson) => lesson.lessonId === initialLessonId && lesson.playable);
    if (match) setSelectedLessonId(match.lessonId);
  }, [initialLessonId, sections]);

  useEffect(() => {
    if (!autoResume || resumeRequested.current || !initialLessonId || loading || !sections) return;
    const lesson = sections
      .flatMap((section) => section.lessons)
      .find((lesson) => lesson.lessonId === initialLessonId);
    if (!lesson?.playable) return;
    resumeRequested.current = true;
    setSelectedLessonId(lesson.lessonId);
    void playback.start(lesson.lessonId);
  }, [autoResume, initialLessonId, loading, sections, playback.start]);

  // Losing entitlement must tear the player down and drop the credential. The
  // release callback is held in a ref so this cleanup runs on unmount only:
  // depending on the controller object directly would re-run it on every state
  // change and immediately discard a freshly issued grant.
  const releaseRef = useRef(playback.release);
  useEffect(() => {
    releaseRef.current = playback.release;
  }, [playback.release]);
  useEffect(
    () => () => {
      releaseRef.current();
      clearSession();
    },
    [],
  );

  /**
   * Current-page exit closure only: the existing owner-checked end for THIS
   * page's own grant is sent best-effort with `keepalive:true` on pagehide
   * and unmount. Switching browser tabs/apps (visibility hidden) is NOT a
   * page exit and must not end playback; background/offline abandonment
   * remains a separate proposal, not an implemented policy. Local cleanup
   * never waits for the request, and the durable server reference guarantees
   * a retry. Closing/unloading cannot guarantee delivery.
   */
  const endRef = useRef(playback.end);
  useEffect(() => {
    endRef.current = playback.end;
  }, [playback.end]);
  useEffect(
    () => () => {
      void endRef.current({ keepalive: true });
    },
    [],
  );
  useEffect(() => {
    const onPageHide = () => {
      void endRef.current({ keepalive: true });
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  const [planSheetOpen, setPlanSheetOpen] = useState(false);
  const [belowPlayerTab, setBelowPlayerTab] = useState<'assessments' | 'notes' | 'files'>('assessments');
  const playerAnchorRef = useRef<HTMLDivElement>(null);
  const planJumpRef = useRef<HTMLButtonElement>(null);
  const planSheetRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<'assessments' | 'notes' | 'files', HTMLButtonElement | null>>({
    assessments: null,
    notes: null,
    files: null,
  });

  useModalKeyboard(planSheetOpen, () => setPlanSheetOpen(false), planSheetRef);

  const selectLesson = useCallback(
    (lessonId: string) => {
      setPlanSheetOpen(false);
      if (playback.requesting || (selectedLessonId === lessonId && playback.grant !== null)) return;
      setSelectedLessonId(lessonId);
      // start() closes the old session and requests the selected lesson.
      void playback.start(lessonId);
      scrollSmoothIfAllowed(playerAnchorRef.current, { block: 'nearest' });
    },
    [playback, selectedLessonId],
  );

  // Lesson materials (lesson files) for the currently selected lesson.
  // This hook is called unconditionally before every early return so the hook
  // order stays stable across loading/error/ready renders. It fetches only the
  // entitlement-checked materials payload; the
  // server re-checks access on every request.
  const signInLost =
    ['TOKEN_MISSING', 'TOKEN_INVALID', 'SESSION_EXPIRED', 'SESSION_REVOKED'].includes(errorCode ?? '') ||
    ['TOKEN_MISSING', 'TOKEN_INVALID', 'SESSION_EXPIRED', 'SESSION_REVOKED'].includes(playback.errorCode ?? '');
  const accessLost =
    signInLost ||
    errorCode === 'LESSON_NOT_FOUND' ||
    errorCode === 'FORBIDDEN' ||
    playback.errorCode === 'LESSON_NOT_FOUND' ||
    playback.errorCode === 'SUBSCRIPTION_REQUIRED' ||
    playback.errorCode === 'FORBIDDEN' ||
    errorCode === 'SUBSCRIPTION_EXPIRED' ||
    errorCode === 'SUBSCRIPTION_REQUIRED' ||
    playback.errorCode === 'PLAYBACK_SESSION_EXPIRED' ||
    playback.errorCode === 'SUBSCRIPTION_EXPIRED';
  const preselectedLessonId =
    sections === null
      ? null
      : (sections
          .flatMap((section) => section.lessons)
          .find((lesson) => lesson.lessonId === selectedLessonId)?.lessonId ?? null);
  const lessonMaterials = useLessonMaterials(preselectedLessonId, accessLost);

  if (loading) {
    return (
      <Container id="main">
        <main className="py-8">
          <LoadingBlock label={t('learningLoading')} />
        </main>
      </Container>
    );
  }

  if (signInLost) {
    return (
      <Container id="main">
        <main className="py-8">
          <h1 className="mb-4 page-title text-ink">{t('learningTitle')}</h1>
          <SignInRequired lang={lang} />
        </main>
      </Container>
    );
  }

  if (
    errorCode === 'SUBSCRIPTION_EXPIRED' ||
    errorCode === 'SUBSCRIPTION_REQUIRED' ||
    playback.errorCode === 'SUBSCRIPTION_EXPIRED' ||
    playback.errorCode === 'SUBSCRIPTION_REQUIRED'
  ) {
    const isExpired =
      errorCode === 'SUBSCRIPTION_EXPIRED' || playback.errorCode === 'SUBSCRIPTION_EXPIRED';
    return (
      <Container id="main">
        <main className="py-8">
          <h1 className="mb-4 page-title text-ink">{t('learningTitle')}</h1>
          <RenewalRequired
            message={isExpired ? t('learningExpiredNotice') : t('learningRequiredNotice')}
            actionLabel={
              isExpired
                ? t('learningRenew')
                : lang === 'ar'
                  ? 'عرض الكورس والاشتراك'
                  : 'View course & subscribe'
            }
            action={() => onRenew(courseSlug)}
          />
        </main>
      </Container>
    );
  }

  if (errorCode !== null || data === null) {
    return (
      <Container id="main">
        <main className="py-8">
          <h1 className="mb-4 page-title text-ink">{t('learningTitle')}</h1>
          <ErrorBlock
            message={t('learningLoadError')}
            retryLabel={lang === 'ar' ? 'إعادة المحاولة' : t('retry')}
            onRetry={reload}
          />
        </main>
      </Container>
    );
  }

  const course = data.course;
  const selectedLesson =
    sections === null
      ? null
      : (sections
          .flatMap((section) => section.lessons)
          .find((lesson) => lesson.lessonId === selectedLessonId) ?? null);
  const entitlementLost = errorCode === 'SUBSCRIPTION_EXPIRED';
  const lessons = (sections ?? data.sections).flatMap((section) => section.lessons);
  const selectedIndex = lessons.findIndex((lesson) => lesson.lessonId === selectedLessonId);
  const previousLesson = lessons[selectedIndex - 1];
  const nextLesson = lessons[selectedIndex + 1];
  const selectedDuration = formatDuration(selectedLesson?.durationSeconds ?? null);

  return (
    <Container id="main">
      <main className="py-5 text-start md:py-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <a
            href="#/dashboard"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-control px-2.5 text-sm font-bold text-primary-strong no-underline transition-colors hover:bg-interactive hover:underline underline-offset-4"
          >
            <IconArrowStart size={16} />
            <span>{lang === 'ar' ? 'العودة إلى دوراتي' : 'Back to my courses'}</span>
          </a>
          {course.expiresAt !== null ? (
            <p
              data-testid="learning-expiry"
              className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold tabular-nums text-ink/80"
            >
              <IconClock size={14} className="shrink-0 text-primary-strong" />
              <span>{labels.expiresOn}</span>
              <span className="inline-flex flex-wrap items-center gap-1">
                <bdi dir={lang === 'ar' ? 'rtl' : 'ltr'} className="inline-block">
                  {formatDate(course.expiresAt, lang)}
                </bdi>
                <span>{lang === 'ar' ? 'بتوقيت القاهرة' : '(Cairo)'}</span>
              </span>
            </p>
          ) : (
            <p
              data-testid="learning-expiry"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-ink/80"
            >
              <IconCheck size={14} className="shrink-0 text-success-fg" />
              <span>
                {lang === 'ar'
                  ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للدورة'
                  : 'No expiry, until permanent course removal'}
              </span>
            </p>
          )}
        </div>
        <div className="mb-5 border-b border-border/70 pb-4">
          <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">
            {lang === 'ar' ? course.titleAr : course.titleEn}
          </h1>
          <p className="mt-1.5 line-clamp-2 max-w-[70ch] text-sm leading-relaxed text-muted">
            {lang === 'ar' ? course.descriptionAr : course.descriptionEn}
          </p>
          {lessons.length > 0 ? (() => {
            const doneCount = lessons.filter((l) => l.completed).length;
            const remainingCount = Math.max(0, lessons.length - doneCount);
            const pct = Math.min(100, Math.round((doneCount / lessons.length) * 100));
            return (
              <div
                data-testid="course-progress-summary"
                className="mt-4 max-w-xl rounded-control border border-border bg-surface px-4 py-3 lg:hidden"
              >
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
                  <span className="text-ink">
                    {lang === 'ar'
                      ? `أكملت ${doneCount} من ${lessons.length} دروس${remainingCount > 0 ? ` · متبقي ${remainingCount}` : ' · أكملت الدورة!'}`
                      : `${doneCount} of ${lessons.length} lessons completed${remainingCount > 0 ? ` · ${remainingCount} remaining` : ' · Course complete!'}`}
                  </span>
                  <span className="text-primary-strong">{pct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-field">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })() : null}
        </div>

        {course.expiresAt ? (() => {
          const daysLeft = Math.ceil(
            (new Date(course.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000),
          );
          if (daysLeft <= 0 || daysLeft > 5) return null;
          return (
            <div
              role="status"
              data-testid="course-expiry-warning"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-pending-fg/55 bg-pending-bg/65 px-4 py-3 text-sm"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <IconAlert size={18} className="mt-0.5 shrink-0 text-pending-fg" />
                <p className="font-bold text-ink">
                  {lang === 'ar'
                    ? `ينتهي اشتراكك في هذه الدورة خلال ${daysLeft === 1 ? 'يوم واحد' : `${daysLeft} أيام`}. جدّده مبكرًا للحفاظ على الوصول.`
                    : `Your subscription expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}. Renew early to keep access.`}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => onRenew(course.slug)}>
                {lang === 'ar' ? 'تجديد الاشتراك' : 'Renew access'}
              </Button>
            </div>
          );
        })() : null}

        {playback.progressError ? (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-pending-fg/60 bg-pending-bg/50 px-4 py-3 text-sm font-semibold text-pending-fg"
            data-testid="progress-save-error"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <IconAlert size={18} className="mt-0.5 shrink-0" />
              <p>
                {lang === 'ar'
                  ? 'تعذّر حفظ آخر موضع للمشاهدة. يمكنك متابعة المشاهدة والمحاولة مرة أخرى.'
                  : 'Your latest progress could not be saved. You can keep watching and retry saving.'}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={playback.retryProgress}>
              {lang === 'ar' ? 'إعادة حفظ التقدّم' : 'Retry saving progress'}
            </Button>
          </div>
        ) : null}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <div ref={playerAnchorRef} className="min-w-0 scroll-mt-24">
            {selectedLesson !== null ? (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-strong/30 bg-selected px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-primary-strong">
                      <IconBook size={13} />
                      <span>
                        {lang === 'ar'
                          ? `الدرس ${selectedIndex + 1} من ${lessons.length}`
                          : `Lesson ${selectedIndex + 1} of ${lessons.length}`}
                      </span>
                    </span>
                    {selectedLesson.completed ? (
                      <span
                        data-testid="lesson-completed-badge"
                        className="inline-flex items-center gap-1 rounded-full border border-success-fg/40 bg-success-bg px-2.5 py-0.5 text-xs font-extrabold text-success-fg"
                      >
                        <IconCheck size={12} />
                        <span>{lang === 'ar' ? 'مكتمل' : 'Completed'}</span>
                      </span>
                    ) : null}
                    {selectedDuration ? (
                      <span
                        dir="ltr"
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-semibold tabular-nums text-muted"
                      >
                        <IconClock size={12} />
                        <span>{selectedDuration}</span>
                      </span>
                    ) : null}
                  </div>
                  <h2 className="mt-1.5 break-words text-base font-extrabold text-ink sm:text-lg">
                    {lang === 'ar' ? selectedLesson.titleAr : selectedLesson.titleEn}
                  </h2>
                </div>
                <button
                  ref={planJumpRef}
                  type="button"
                  data-testid="course-plan-jump"
                  aria-expanded={planSheetOpen}
                  onClick={() => setPlanSheetOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-border-strong bg-elevated px-3.5 text-sm font-bold text-ink transition-colors hover:border-primary-strong hover:bg-interactive lg:hidden"
                >
                  <IconCourses size={16} />
                  <span>{lang === 'ar' ? 'عرض دروس الدورة' : 'View course lessons'}</span>
                </button>
              </div>
            ) : null}
            {playback.grant !== null && selectedLesson !== null ? (
              <DashLessonPlayer
                key={playback.grant.referenceId}
                grant={playback.grant}
                autoPlay={autoResume && selectedLessonId === initialLessonId}
                entitlementLost={entitlementLost}
                courseRef={courseSlug}
                lessonId={selectedLesson.lessonId}
                labels={playerLabels(t, lang)}
                timeGetterRef={timeGetterRef}
                seekRequest={seekRequest}
                nextAction={
                  nextLesson?.playable
                    ? {
                        label:
                          lang === 'ar'
                            ? `الدرس التالي: ${nextLesson.titleAr}`
                            : `Next lesson: ${nextLesson.titleEn}`,
                        onClick: () => selectLesson(nextLesson.lessonId),
                      }
                    : nextLesson?.locked
                      ? {
                          label:
                            lang === 'ar'
                              ? 'ابدأ الواجب المطلوب لفتح الدرس التالي'
                              : 'Complete required assessment to unlock next',
                          onClick: () => {
                            setBelowPlayerTab('assessments');
                            requestAnimationFrame(() =>
                              scrollSmoothIfAllowed(
                                document.getElementById('lesson-assessments-anchor'),
                                { block: 'start' },
                              ),
                            );
                          },
                        }
                      : null
                }
                onRetry={() => void playback.start(selectedLesson.lessonId)}
                onProgress={(position, duration, completed, keepalive) =>
                  playback.reportProgress(
                    selectedLesson.lessonId,
                    position,
                    duration,
                    completed,
                    keepalive,
                  )
                }
                onEnded={() => {
                  // Natural completion ends the external session.
                  playback.markSessionEnded(playback.grant?.referenceId ?? '');
                }}
                onExpire={() => {
                  // Token expiry or a failed renewal genuinely ends the session.
                  playback.end().catch(() => undefined);
                }}
                onError={() => {
                  // Deliberately NOT a release: the grant is kept so the player
                  // can keep showing its error state and the viewer can retry.
                  // The player already discards the transient credential itself.
                }}
              />
            ) : lessons.length === 0 ? (
              <div
                data-testid="player-placeholder"
                className="flex flex-col items-center justify-center gap-3 rounded-card border border-border bg-surface px-6 py-10 text-center"
              >
                <span
                  aria-hidden="true"
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-elevated text-primary-strong"
                >
                  <IconBook size={22} />
                </span>
                <h2 className="text-lg font-extrabold text-ink">
                  {lang === 'ar'
                    ? 'لم تُنشر دروس في هذه الدورة بعد'
                    : 'No lessons have been published yet'}
                </h2>
                <p className="max-w-md text-sm leading-relaxed text-ink/75">
                  {lang === 'ar'
                    ? 'ستظهر الدروس هنا فور نشرها. يمكنك العودة إلى دوراتك ومتابعة الدورات الأخرى في هذه الأثناء.'
                    : 'Lessons will appear here as soon as they are published. You can return to your courses in the meantime.'}
                </p>
                <a
                  href="#/dashboard"
                  className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-extrabold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
                >
                  <IconArrowStart size={16} />
                  <span>{lang === 'ar' ? 'العودة إلى دوراتي' : 'Return to my courses'}</span>
                </a>
              </div>
            ) : (
              <div
                data-testid="player-placeholder"
                className="relative flex aspect-video w-full flex-col items-center justify-center gap-4 overflow-hidden rounded-card border border-player-border/70 learning-video-surface p-6 text-center text-player-text shadow-lift"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgb(0_229_245_/_0.10),transparent_60%)]"
                />
                {selectedLesson?.playable ? (
                  <div className="relative flex max-w-md flex-col items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-14 w-14 items-center justify-center rounded-full border border-primary/45 bg-primary/15 text-primary-strong shadow-lift"
                    >
                      <IconPlay size={24} />
                    </span>
                    <div className="space-y-1">
                      <p className="text-base font-extrabold text-player-text sm:text-lg">
                        {lang === 'ar' ? selectedLesson.titleAr : selectedLesson.titleEn}
                      </p>
                      <p className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-semibold tabular-nums text-player-muted sm:text-sm">
                        {selectedLesson.resumePositionSeconds > 0 ? (
                          lang === 'ar' ? (
                            <>
                              <span>متابعة من</span>
                              <bdi dir="ltr" className="inline-block">
                                {formatClock(selectedLesson.resumePositionSeconds)}
                              </bdi>
                              {selectedDuration ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>المدة</span>
                                  <bdi dir="ltr" className="inline-block">{selectedDuration}</bdi>
                                </>
                              ) : null}
                            </>
                          ) : (
                            <>
                              <span>
                                {`Resume at ${formatClock(selectedLesson.resumePositionSeconds)}`}
                              </span>
                              {selectedDuration ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{selectedDuration}</span>
                                </>
                              ) : null}
                            </>
                          )
                        ) : selectedDuration ? (
                          <bdi dir="ltr" className="inline-block">{selectedDuration}</bdi>
                        ) : null}
                      </p>
                    </div>
                    <Button
                      data-testid="learning-start-playback"
                      disabled={playback.requesting}
                      className="mt-1 px-6 py-3 text-base"
                      onClick={() => void playback.start(selectedLesson.lessonId)}
                    >
                      <IconPlay size={18} />
                      <span>
                        {playback.requesting
                          ? t('learningRequesting')
                          : selectedLesson.resumePositionSeconds > 0
                            ? lang === 'ar'
                              ? 'استئناف الدرس'
                              : labels.resume
                            : t('learningStartLesson')}
                      </span>
                    </Button>
                  </div>
                ) : (
                  <p className="relative max-w-md text-sm font-semibold text-player-muted sm:text-base">
                    {t('learningSelectLesson')}
                  </p>
                )}
              </div>
            )}
            {playback.errorCode !== null ? (
              <div className="mt-3">
                <ErrorBlock
                  message={
                    playback.errorCode === 'PLAYBACK_DEVICE_LIMIT'
                      ? (t('playerDeviceDetail') as string)
                      : playback.errorCode === 'PLAYBACK_DEVICE_REVOKED'
                        ? (t('playerRevokedDetail') as string)
                        : playback.errorCode === 'PLAYBACK_STREAM_LIMIT'
                          ? (t('playerStreamDetail') as string)
                          : playback.errorCode === 'PLAYBACK_SESSION_EXPIRED' ||
                              playback.errorCode === 'SUBSCRIPTION_EXPIRED'
                            ? (t('playerExpiredDetail') as string)
                            : playback.errorCode === 'DRM_DEPENDENCY_FAILED'
                              ? (t('playerNetworkDetail') as string)
                              : t('learningPlaybackError')
                  }
                />
                {playback.errorCode === 'PLAYBACK_STREAM_LIMIT' && selectedLesson ? (
                  <OwnSessionRecovery
                    onRecovered={() => {
                      // Only offer starting again after confirmed closure.
                      void playback.start(selectedLesson.lessonId);
                    }}
                  />
                ) : null}
              </div>
            ) : null}
            {selectedLesson !== null ? (
              <div
                className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface p-3.5"
                aria-label={lang === 'ar' ? 'التنقل بين الدروس' : 'Lesson navigation'}
              >
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="previous-lesson"
                  disabled={!previousLesson?.playable || playback.requesting}
                  disabledReason={
                    playback.requesting
                      ? undefined
                      : !previousLesson
                        ? {
                            ar: 'هذا هو الدرس الأول؛ لا يوجد درس سابق.',
                            en: 'You are at the first lesson; there is no previous lesson.',
                          }
                        : previousLesson.locked
                          ? {
                              ar: 'أتمّ الاختبارات المطلوبة أولًا لفتح هذا الدرس.',
                              en: 'Pass the required assessments to unlock this lesson.',
                            }
                          : {
                              ar: 'فيديو هذا الدرس غير متاح حاليًا.',
                              en: 'This lesson video is currently unavailable.',
                            }
                  }
                  onClick={() => previousLesson && selectLesson(previousLesson.lessonId)}
                >
                  <IconArrowStart size={16} />
                  <span>{lang === 'ar' ? 'الدرس السابق' : 'Previous lesson'}</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="next-lesson"
                  disabled={!nextLesson?.playable || nextLesson?.locked || playback.requesting}
                  className={nextLesson?.locked ? 'opacity-55' : undefined}
                  disabledReason={
                    playback.requesting
                      ? undefined
                      : !nextLesson
                        ? {
                            ar: 'هذا هو الدرس الأخير؛ لا يوجد درس تالٍ.',
                            en: 'You are at the last lesson; there is no next lesson.',
                          }
                        : nextLesson.locked
                          ? {
                              ar: 'أتمّ الاختبارات المطلوبة أولًا لفتح الدرس التالي.',
                              en: 'Pass the required assessments to unlock the next lesson.',
                            }
                          : {
                              ar: 'فيديو هذا الدرس غير متاح حاليًا.',
                              en: 'This lesson video is currently unavailable.',
                            }
                  }
                  onClick={() => nextLesson && !nextLesson.locked && selectLesson(nextLesson.lessonId)}
                >
                  {nextLesson?.locked ? <IconLock size={14} /> : null}
                  <span>{lang === 'ar' ? 'الدرس التالي' : 'Next lesson'}</span>
                  <IconArrowEnd size={16} />
                </Button>
                {nextLesson?.locked ? (
                  <p className="flex w-full items-center gap-2 rounded-control border border-pending-fg/40 bg-pending-bg/40 px-3 py-2 text-xs font-semibold text-pending-fg sm:text-sm">
                    <IconLock size={15} className="shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? 'أتمّ الاختبارات المطلوبة أدناه أولًا لفتح الدرس التالي.'
                        : 'Pass the required assessments below before moving to the next lesson.'}
                    </span>
                  </p>
                ) : null}
              </div>
            ) : null}
            {selectedLesson !== null ? (
              <div className="mt-4">
                <div
                  role="tablist"
                  aria-label={lang === 'ar' ? 'أقسام الدرس' : 'Lesson panels'}
                  className="mb-3 flex gap-1 rounded-xl border border-border bg-field p-1 lg:hidden"
                >
                  {(
                    [
                      ['assessments', lang === 'ar' ? 'الاختبارات' : 'Assessments', 'lesson-assessments-anchor'],
                      ['notes', lang === 'ar' ? 'ملاحظاتك' : 'Notes', 'lesson-panel-notes'],
                      [
                        'files',
                        lang === 'ar'
                          ? `الملفات (${lessonMaterials.resources.length})`
                          : `Files (${lessonMaterials.resources.length})`,
                        'lesson-panel-files',
                      ],
                    ] as const
                  ).map(([tabId, tabLabel, panelId], idx, list) => (
                    <button
                      key={tabId}
                      ref={(el) => {
                        tabRefs.current[tabId] = el;
                      }}
                      type="button"
                      role="tab"
                      id={`lesson-tab-${tabId}`}
                      aria-selected={belowPlayerTab === tabId}
                      aria-controls={panelId}
                      tabIndex={belowPlayerTab === tabId ? 0 : -1}
                      onClick={() => setBelowPlayerTab(tabId)}
                      onKeyDown={(e) => {
                        const rtl = lang === 'ar';
                        let nextIdx: number | null = null;
                        if (e.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + list.length) % list.length;
                        else if (e.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + list.length) % list.length;
                        else if (e.key === 'Home') nextIdx = 0;
                        else if (e.key === 'End') nextIdx = list.length - 1;
                        if (nextIdx === null) return;
                        e.preventDefault();
                        const nextId = list[nextIdx][0];
                        setBelowPlayerTab(nextId);
                        tabRefs.current[nextId]?.focus();
                      }}
                      className={`min-h-[44px] flex-1 rounded-lg px-2.5 py-2 text-xs font-bold tabular-nums transition-colors sm:text-sm ${
                        belowPlayerTab === tabId ? 'bg-primary text-primary-ink' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {tabLabel}
                    </button>
                  ))}
                </div>
                <div
                  id="lesson-assessments-anchor"
                  role="tabpanel"
                  aria-labelledby="lesson-tab-assessments"
                  className={`scroll-mt-24 ${belowPlayerTab !== 'assessments' ? 'max-lg:hidden' : ''}`}
                >
                  <LessonAssessments key={selectedLesson.lessonId} lessonId={selectedLesson.lessonId} />
                </div>
                <div
                  id="lesson-panel-notes"
                  role="tabpanel"
                  aria-labelledby="lesson-tab-notes"
                  className={belowPlayerTab !== 'notes' ? 'max-lg:hidden' : ''}
                >
                  <LessonNotes
                    userId={user?.id ?? null}
                    lessonId={selectedLesson.lessonId}
                    lang={lang}
                    getCurrentSeconds={() => timeGetterRef.current()}
                    canSeek={playback.grant !== null}
                    onSeek={(seconds) => {
                      setSeekRequest({ id: Date.now(), seconds });
                      scrollSmoothIfAllowed(playerAnchorRef.current, { block: 'nearest' });
                    }}
                  />
                </div>
                <div
                  id="lesson-panel-files"
                  role="tabpanel"
                  aria-labelledby="lesson-tab-files"
                  className={belowPlayerTab !== 'files' ? 'max-lg:hidden' : ''}
                >
                  <ResourcesPanel
                    key={`resources-${preselectedLessonId}`}
                    onAccessLost={lessonMaterials.clearAccess}
                    lang={lang}
                    loading={lessonMaterials.loading}
                    errorCode={lessonMaterials.errorCode}
                    resources={lessonMaterials.resources}
                    onRetry={lessonMaterials.retry}
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div id="course-plan" className="course-plan-sidebar min-w-0 scroll-mt-24 max-lg:hidden">
            <CoursePlan
              sections={sections ?? data.sections}
              selectedLessonId={selectedLessonId}
              onSelect={selectLesson}
              disabled={playback.requesting}
            />
          </div>
        </div>
        {planSheetOpen && typeof document !== 'undefined'
          ? createPortal(
              <div
                ref={planSheetRef}
                tabIndex={-1}
                className="fixed inset-0 z-50 lg:hidden"
                role="dialog"
                aria-modal="true"
                aria-label={lang === 'ar' ? 'محتوى الكورس' : 'Course plan'}
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
              >
                <button
                  type="button"
                  aria-label={lang === 'ar' ? 'إغلاق محتوى الكورس' : 'Close course plan'}
                  onClick={() => setPlanSheetOpen(false)}
                  className="fayq-fade-in absolute inset-0 h-full w-full cursor-default bg-scrim"
                />
                <div className="fayq-sheet-in absolute inset-x-0 bottom-0 max-h-[82dvh] overflow-y-auto rounded-t-2xl border border-border bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-lift">
                  <div aria-hidden="true" className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-border-strong" />
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-ink">
                      {lang === 'ar' ? 'محتوى الكورس' : 'Course plan'}
                    </h2>
                    <button
                      type="button"
                      aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                      onClick={() => setPlanSheetOpen(false)}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control text-muted hover:bg-interactive hover:text-ink"
                    >
                      <IconClose size={18} />
                    </button>
                  </div>
                  <CoursePlan
                    sections={sections ?? data.sections}
                    selectedLessonId={selectedLessonId}
                    onSelect={selectLesson}
                    disabled={playback.requesting}
                  />
                </div>
              </div>,
              document.body,
            )
          : null}
      </main>
    </Container>
  );
}

type Translate = ReturnType<typeof useTranslate>;

function playerLabels(t: Translate, lang: 'ar' | 'en'): {
  loading: string;
  ready: string;
  playing: string;
  paused: string;
  ended: string;
  error: string;
  expired: string;
  play: string;
  pause: string;
  resume: string;
  retry: string;
  playerLabel: string;
  unsupported: string;
  fullscreen: string;
  exitFullscreen: string;
  needsGesture: string;
  unsupportedDetail: string;
  unsupportedMediaDetail: string;
  networkDetail: string;
  expiredDetail: string;
  deviceDetail: string;
  revokedDetail: string;
  streamDetail: string;
} {
  return {
    loading: t('playerLoading'),
    ready: t('playerReady'),
    playing: t('playerPlaying'),
    paused: t('playerPaused'),
    ended: t('playerEnded'),
    error: t('playerError'),
    expired: t('playerExpired'),
    play: t('playerPlay'),
    pause: t('playerPause'),
    resume: t('playerResume'),
    retry: lang === 'ar' ? 'إعادة المحاولة' : t('retry'),
    playerLabel: t('playerLabel'),
    unsupported: t('playerUnsupported'),
    fullscreen: t('playerFullscreen'),
    exitFullscreen: t('playerExitFullscreen'),
    needsGesture: t('playerNeedsGesture'),
    unsupportedDetail: t('playerUnsupportedDetail'),
    unsupportedMediaDetail: t('playerUnsupportedMediaDetail'),
    networkDetail: t('playerNetworkDetail'),
    expiredDetail: t('playerExpiredDetail'),
    deviceDetail: t('playerDeviceDetail'),
    revokedDetail: t('playerRevokedDetail'),
    streamDetail: t('playerStreamDetail'),
  };
}
