/** Protected course learning page (M5): outline + player + expiry states. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
import { formatDuration } from '../materials/duration';
import { OwnSessionRecovery } from '../sessions/OwnSessionRecovery';
import { Button } from '../../../components/ui/Button';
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

  useEffect(() => {
    if (!planSheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPlanSheetOpen(false);
        planJumpRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [planSheetOpen]);

  const selectLesson = useCallback(
    (lessonId: string) => {
      setPlanSheetOpen(false);
      if (playback.requesting || (selectedLessonId === lessonId && playback.grant !== null)) return;
      setSelectedLessonId(lessonId);
      // start() closes the old session and requests the selected lesson.
      void playback.start(lessonId);
      playerAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
    playback.errorCode === 'SUBSCRIPTION_EXPIRED'
  ) {
    return (
      <Container id="main">
        <main className="py-8">
          <h1 className="mb-4 page-title text-ink">{t('learningTitle')}</h1>
          <RenewalRequired
            message={
              errorCode === 'SUBSCRIPTION_EXPIRED' || playback.errorCode === 'SUBSCRIPTION_EXPIRED'
                ? t('learningExpiredNotice')
                : t('learningRequiredNotice')
            }
            actionLabel={t('learningRenew')}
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
            <span>{lang === 'ar' ? 'رجوع لكورساتي' : 'Back to my courses'}</span>
          </a>
          {course.expiresAt !== null ? (
            <p
              data-testid="learning-expiry"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold tabular-nums text-muted"
            >
              <IconClock size={14} className="text-primary-strong" />
              <span>
                {labels.expiresOn} {formatDate(course.expiresAt, lang)} (
                {lang === 'ar' ? 'القاهرة' : 'Cairo'})
              </span>
            </p>
          ) : (
            <p
              data-testid="learning-expiry"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-muted"
            >
              <IconCheck size={14} className="text-success-fg" />
              <span>
                {lang === 'ar'
                  ? 'مفتوح من غير مدة انتهاء — لحد الحذف النهائي للكورس'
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
                      ? `خلصت ${doneCount} من ${lessons.length} دروس${remainingCount > 0 ? ` · متبقي ${remainingCount}` : ' · خلّصت الكورس!'}`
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
                    ? `اشتراكك في الكورس ده هيخلص خلال ${daysLeft === 1 ? 'يوم واحد' : `${daysLeft} أيام`}. جدّده بدري عشان ما تفوتش دروسك.`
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
                  ? 'ما قدرناش نحفظ مكانك الأخير في الدرس. تقدر تكمّل مشاهدة وتجرّب تحفظ تاني.'
                  : 'Your latest progress could not be saved. You can keep watching and retry saving.'}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={playback.retryProgress}>
              {lang === 'ar' ? 'حفظ التقدم تاني' : 'Retry saving progress'}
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
                  <span>{lang === 'ar' ? 'محتوى الكورس' : 'Course plan'}</span>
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
                          onClick: () =>
                            document
                              .getElementById('lesson-assessments-anchor')
                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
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
            ) : (
              <div
                data-testid="player-placeholder"
                className="relative flex aspect-video w-full flex-col items-center justify-center gap-4 overflow-hidden rounded-card border border-player-border/70 learning-video-surface p-6 text-center text-player-text shadow-lift"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgb(201_242_77_/_0.14),transparent_60%)]"
                />
                <span
                  aria-hidden="true"
                  className="relative flex h-14 w-14 items-center justify-center rounded-full border border-player-border bg-player-elevated/90 text-primary shadow-rest"
                >
                  <IconPlay size={24} />
                </span>
                <div className="relative max-w-lg space-y-1.5">
                  <span className="block text-base font-bold text-player-text sm:text-lg">
                    {selectedLesson
                      ? lang === 'ar'
                        ? selectedLesson.titleAr
                        : selectedLesson.titleEn
                      : t('learningSelectLesson')}
                  </span>
                  {selectedDuration ? (
                    <span
                      dir="ltr"
                      className="inline-flex items-center gap-1.5 rounded-full border border-player-border/70 bg-player-surface/90 px-3 py-0.5 text-xs font-semibold tabular-nums text-player-muted"
                    >
                      <IconClock size={12} />
                      <span>{selectedDuration}</span>
                    </span>
                  ) : null}
                </div>
                {selectedLesson?.playable ? (
                  <Button
                    data-testid="learning-start-playback"
                    disabled={playback.requesting}
                    className="relative"
                    onClick={() => void playback.start(selectedLesson.lessonId)}
                  >
                    <IconPlay size={17} />
                    <span>
                      {playback.requesting
                        ? t('learningRequesting')
                        : selectedLesson.resumePositionSeconds > 0
                          ? lang === 'ar'
                            ? 'كمّل الدرس'
                            : labels.resume
                          : t('learningStartLesson')}
                    </span>
                  </Button>
                ) : null}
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
                            ar: 'ده أول درس — مفيش درس قبله.',
                            en: 'You are at the first lesson; there is no previous lesson.',
                          }
                        : previousLesson.locked
                          ? {
                              ar: 'خلّص الاختبارات المطلوبة الأول عشان الدرس ده يتفتح.',
                              en: 'Pass the required assessments to unlock this lesson.',
                            }
                          : {
                              ar: 'فيديو الدرس ده مش متاح دلوقتي.',
                              en: 'This lessons video is currently unavailable.',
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
                  disabled={!nextLesson?.playable || playback.requesting}
                  disabledReason={
                    playback.requesting
                      ? undefined
                      : !nextLesson
                        ? {
                            ar: 'ده آخر درس — مفيش درس بعده.',
                            en: 'You are at the last lesson; there is no next lesson.',
                          }
                        : nextLesson.locked
                          ? {
                              ar: 'خلّص الاختبارات المطلوبة الأول عشان الدرس اللي بعده يتفتح.',
                              en: 'Pass the required assessments to unlock this lesson.',
                            }
                          : {
                              ar: 'فيديو الدرس ده مش متاح دلوقتي.',
                              en: 'This lessons video is currently unavailable.',
                            }
                  }
                  onClick={() => nextLesson && selectLesson(nextLesson.lessonId)}
                >
                  <span>{lang === 'ar' ? 'الدرس اللي بعده' : 'Next lesson'}</span>
                  <IconArrowEnd size={16} />
                </Button>
                {nextLesson?.locked ? (
                  <p className="flex w-full items-center gap-2 rounded-control border border-pending-fg/40 bg-pending-bg/40 px-3 py-2 text-xs font-semibold text-pending-fg sm:text-sm">
                    <IconLock size={15} className="shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? 'خلّص الاختبارات المطلوبة تحت الأول عشان يتفتحلك الدرس اللي بعده.'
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
                      ['assessments', lang === 'ar' ? 'الاختبارات' : 'Assessments'],
                      ['notes', lang === 'ar' ? 'ملاحظاتك' : 'Notes'],
                      [
                        'files',
                        lang === 'ar'
                          ? `الملفات (${lessonMaterials.resources.length})`
                          : `Files (${lessonMaterials.resources.length})`,
                      ],
                    ] as const
                  ).map(([tabId, tabLabel]) => (
                    <button
                      key={tabId}
                      type="button"
                      role="tab"
                      aria-selected={belowPlayerTab === tabId}
                      onClick={() => setBelowPlayerTab(tabId)}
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
                  className={`scroll-mt-24 ${belowPlayerTab !== 'assessments' ? 'max-lg:hidden' : ''}`}
                >
                  <LessonAssessments key={selectedLesson.lessonId} lessonId={selectedLesson.lessonId} />
                </div>
                <div className={belowPlayerTab !== 'notes' ? 'max-lg:hidden' : ''}>
                  <LessonNotes
                    lessonId={selectedLesson.lessonId}
                    lang={lang}
                    getCurrentSeconds={() => timeGetterRef.current()}
                    canSeek={playback.grant !== null}
                    onSeek={(seconds) => {
                      setSeekRequest({ id: Date.now(), seconds });
                      playerAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }}
                  />
                </div>
                <div className={belowPlayerTab !== 'files' ? 'max-lg:hidden' : ''}>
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
                className="fixed inset-0 z-50 lg:hidden"
                role="dialog"
                aria-modal="true"
                aria-label={lang === 'ar' ? 'محتوى الكورس' : 'Course plan'}
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
              >
                <button
                  type="button"
                  aria-label={lang === 'ar' ? 'إغلاق محتوى الكورس' : 'Close course plan'}
                  onClick={() => {
                    setPlanSheetOpen(false);
                    planJumpRef.current?.focus();
                  }}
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
                      onClick={() => {
                        setPlanSheetOpen(false);
                        planJumpRef.current?.focus();
                      }}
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
