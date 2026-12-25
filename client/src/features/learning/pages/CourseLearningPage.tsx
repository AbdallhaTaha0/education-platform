/** Protected course learning page (M5): outline + player + expiry states. */
import { useCallback, useRef, useState } from 'react';
import { Container } from '../../../components/ui/Card';
import { useModalKeyboard } from '../../../components/ui/useModalKeyboard';
import { useLang, useTranslate } from '../../../i18n';
import { scrollSmoothIfAllowed } from '../../../utils/scroll';
import { LessonAssessments } from '../../assessments/LessonAssessments';
import { BelowPlayerTabs, type BelowPlayerTab } from '../components/course-learning/BelowPlayerTabs';
import { CourseHeaderBar } from '../components/course-learning/CourseHeaderBar';
import { CoursePlanSheet } from '../components/course-learning/CoursePlanSheet';
import { LessonNavigationBar } from '../components/course-learning/LessonNavigationBar';
import { playerLabels } from '../components/course-learning/playerLabels';
import { PlayerPlaceholder } from '../components/course-learning/PlayerPlaceholder';
import { SelectedLessonHeader } from '../components/course-learning/SelectedLessonHeader';
import { useCourseSelection } from '../components/course-learning/useCourseSelection';
import { CoursePlan, useLearningLabels } from '../components/CoursePlan';
import { ErrorBlock, LoadingBlock, RenewalRequired, SignInRequired } from '../components/Learning';
import { LessonNotesPanel } from '../components/LessonNotesPanel';
import { useOutline, usePlayback } from '../hooks/useLearning';
import { formatDuration } from '../materials/duration';
import { ResourcesPanel } from '../materials/LessonMaterials';
import { useLessonMaterials } from '../materials/useLessonMaterials';
import { DashLessonPlayer } from '../player/Player';
import { OwnSessionRecovery } from '../sessions/OwnSessionRecovery';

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
  const playback = usePlayback(courseSlug);
  const { sections, selectedLessonId, setSelectedLessonId } = useCourseSelection({
    data,
    loading,
    playback,
    initialLessonId,
    autoResume,
  });
  const labels = useLearningLabels();
  const timeGetterRef = useRef<() => number>(() => 0);
  const [seekRequest, setSeekRequest] = useState<{ id: number; seconds: number } | null>(null);
  const [planSheetOpen, setPlanSheetOpen] = useState(false);
  const [belowPlayerTab, setBelowPlayerTab] = useState<BelowPlayerTab>('assessments');
  const playerAnchorRef = useRef<HTMLDivElement>(null);
  const planJumpRef = useRef<HTMLButtonElement>(null);
  const planSheetRef = useRef<HTMLDivElement>(null);
  useModalKeyboard(planSheetOpen, () => setPlanSheetOpen(false), planSheetRef);

  const selectLesson = useCallback(
    (lessonId: string) => {
      setPlanSheetOpen(false);
      if (playback.requesting || (selectedLessonId === lessonId && playback.grant !== null)) return;
      setSelectedLessonId(lessonId);
      void playback.start(lessonId);
      scrollSmoothIfAllowed(playerAnchorRef.current, { block: 'nearest' });
    },
    [playback, selectedLessonId, setSelectedLessonId],
  );

  const signInLost =
    ['TOKEN_MISSING', 'TOKEN_INVALID', 'SESSION_EXPIRED', 'SESSION_REVOKED'].includes(errorCode ?? '') ||
    ['TOKEN_MISSING', 'TOKEN_INVALID', 'SESSION_EXPIRED', 'SESSION_REVOKED'].includes(playback.errorCode ?? '');
  const accessLost =
    signInLost ||
    ['LESSON_NOT_FOUND', 'FORBIDDEN', 'SUBSCRIPTION_EXPIRED', 'SUBSCRIPTION_REQUIRED'].includes(errorCode ?? '') ||
    ['LESSON_NOT_FOUND', 'SUBSCRIPTION_REQUIRED', 'FORBIDDEN', 'PLAYBACK_SESSION_EXPIRED', 'SUBSCRIPTION_EXPIRED'].includes(playback.errorCode ?? '');
  const preselectedLessonId =
    sections === null
      ? null
      : (sections.flatMap((s) => s.lessons).find((l) => l.lessonId === selectedLessonId)?.lessonId ?? null);
  const lessonMaterials = useLessonMaterials(preselectedLessonId, accessLost);

  if (loading) {
    return (
      <Container id="main">
        <main className="py-8"><LoadingBlock label={t('learningLoading')} /></main>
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
    errorCode === 'SUBSCRIPTION_EXPIRED' || errorCode === 'SUBSCRIPTION_REQUIRED' ||
    playback.errorCode === 'SUBSCRIPTION_EXPIRED' || playback.errorCode === 'SUBSCRIPTION_REQUIRED'
  ) {
    const isExpired = errorCode === 'SUBSCRIPTION_EXPIRED' || playback.errorCode === 'SUBSCRIPTION_EXPIRED';
    return (
      <Container id="main">
        <main className="py-8">
          <h1 className="mb-4 page-title text-ink">{t('learningTitle')}</h1>
          <RenewalRequired
            message={isExpired ? t('learningExpiredNotice') : t('learningRequiredNotice')}
            actionLabel={isExpired ? t('learningRenew') : lang === 'ar' ? 'عرض الكورس والاشتراك' : 'View course & subscribe'}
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
          <ErrorBlock message={t('learningLoadError')} retryLabel={lang === 'ar' ? 'إعادة المحاولة' : t('retry')} onRetry={reload} />
        </main>
      </Container>
    );
  }

  const course = data.course;
  const lessons = (sections ?? data.sections).flatMap((s) => s.lessons);
  const selectedLesson = sections === null ? null : (lessons.find((l) => l.lessonId === selectedLessonId) ?? null);
  const selectedIndex = lessons.findIndex((l) => l.lessonId === selectedLessonId);
  const previousLesson = lessons[selectedIndex - 1];
  const nextLesson = lessons[selectedIndex + 1];
  const selectedDuration = formatDuration(selectedLesson?.durationSeconds ?? null);
  const playbackErrorMessage =
    playback.errorCode === 'PLAYBACK_DEVICE_LIMIT' ? t('playerDeviceDetail')
    : playback.errorCode === 'PLAYBACK_DEVICE_REVOKED' ? t('playerRevokedDetail')
    : playback.errorCode === 'PLAYBACK_STREAM_LIMIT' ? t('playerStreamDetail')
    : playback.errorCode === 'PLAYBACK_SESSION_EXPIRED' || playback.errorCode === 'SUBSCRIPTION_EXPIRED' ? t('playerExpiredDetail')
    : playback.errorCode === 'DRM_DEPENDENCY_FAILED' ? t('playerNetworkDetail')
    : t('learningPlaybackError');

  return (
    <Container id="main">
      <main className="py-5 text-start md:py-7">
        <CourseHeaderBar
          course={course}
          lessons={lessons}
          expiresOnLabel={labels.expiresOn}
          progressError={Boolean(playback.progressError)}
          onRetryProgress={playback.retryProgress}
          onRenew={onRenew}
          lang={lang}
        />

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <div ref={playerAnchorRef} className="min-w-0 scroll-mt-24">
            {selectedLesson !== null ? (
              <SelectedLessonHeader
                lesson={selectedLesson}
                index={selectedIndex}
                totalLessons={lessons.length}
                duration={selectedDuration}
                planJumpRef={planJumpRef}
                planSheetOpen={planSheetOpen}
                onOpenPlanSheet={() => setPlanSheetOpen(true)}
                lang={lang}
              />
            ) : null}

            {playback.grant !== null && selectedLesson !== null ? (
              <DashLessonPlayer
                key={playback.grant.referenceId}
                grant={playback.grant}
                autoPlay={autoResume && selectedLessonId === initialLessonId}
                entitlementLost={errorCode === 'SUBSCRIPTION_EXPIRED'}
                courseRef={courseSlug}
                lessonId={selectedLesson.lessonId}
                labels={playerLabels(t, lang)}
                timeGetterRef={timeGetterRef}
                seekRequest={seekRequest}
                nextAction={
                  nextLesson?.playable
                    ? { label: lang === 'ar' ? `الدرس التالي: ${nextLesson.titleAr}` : `Next lesson: ${nextLesson.titleEn}`, onClick: () => selectLesson(nextLesson.lessonId) }
                    : nextLesson?.locked
                      ? {
                          label: lang === 'ar' ? 'ابدأ الواجب المطلوب لفتح الدرس التالي' : 'Complete required assessment to unlock next',
                          onClick: () => {
                            setBelowPlayerTab('assessments');
                            requestAnimationFrame(() => scrollSmoothIfAllowed(document.getElementById('lesson-assessments-anchor'), { block: 'start' }));
                          },
                        }
                      : null
                }
                onRetry={() => void playback.start(selectedLesson.lessonId)}
                onProgress={(pos, dur, completed, keepalive) => playback.reportProgress(selectedLesson.lessonId, pos, dur, completed, keepalive)}
                onEnded={() => playback.markSessionEnded(playback.grant?.referenceId ?? '')}
                onExpire={() => { playback.end().catch(() => undefined); }}
                onError={() => { /* grant retained so viewer can see error and retry */ }}
              />
            ) : (
              <PlayerPlaceholder
                lessonCount={lessons.length}
                selectedLesson={selectedLesson}
                selectedDuration={selectedDuration}
                requesting={playback.requesting}
                resumeLabel={labels.resume}
                onStart={(id) => void playback.start(id)}
                lang={lang}
              />
            )}

            {playback.errorCode !== null ? (
              <div className="mt-3">
                <ErrorBlock message={playbackErrorMessage} />
                {playback.errorCode === 'PLAYBACK_STREAM_LIMIT' && selectedLesson ? (
                  <OwnSessionRecovery onRecovered={() => { void playback.start(selectedLesson.lessonId); }} />
                ) : null}
              </div>
            ) : null}

            {selectedLesson !== null ? (
              <>
                <LessonNavigationBar
                  previousLesson={previousLesson}
                  nextLesson={nextLesson}
                  requesting={playback.requesting}
                  onSelectLesson={selectLesson}
                  lang={lang}
                />
                <BelowPlayerTabs
                  activeTab={belowPlayerTab}
                  onTabChange={setBelowPlayerTab}
                  filesCount={lessonMaterials.resources.length}
                  lang={lang}
                  assessmentsPanel={<LessonAssessments key={selectedLesson.lessonId} lessonId={selectedLesson.lessonId} />}
                  notesPanel={
                    <LessonNotesPanel
                      courseSlug={courseSlug}
                      lessonId={selectedLesson.lessonId}
                      getCurrentSeconds={() => timeGetterRef.current()}
                      onSeek={(seconds) => {
                        setSeekRequest({ id: Date.now(), seconds });
                        scrollSmoothIfAllowed(playerAnchorRef.current, { block: 'nearest' });
                      }}
                    />
                  }
                  filesPanel={
                    <ResourcesPanel
                      key={`resources-${preselectedLessonId}`}
                      onAccessLost={lessonMaterials.clearAccess}
                      lang={lang}
                      loading={lessonMaterials.loading}
                      errorCode={lessonMaterials.errorCode}
                      resources={lessonMaterials.resources}
                      onRetry={lessonMaterials.retry}
                    />
                  }
                />
              </>
            ) : null}
          </div>

          <div id="course-plan" className="course-plan-sidebar min-w-0 scroll-mt-24 max-lg:hidden">
            <CoursePlan courseSlug={courseSlug} sections={sections ?? data.sections} selectedLessonId={selectedLessonId} onSelect={selectLesson} disabled={playback.requesting} />
          </div>
        </div>

        <CoursePlanSheet open={planSheetOpen} sheetRef={planSheetRef} onClose={() => setPlanSheetOpen(false)} lang={lang}>
          <CoursePlan courseSlug={courseSlug} sections={sections ?? data.sections} selectedLessonId={selectedLessonId} onSelect={selectLesson} disabled={playback.requesting} />
        </CoursePlanSheet>
      </main>
    </Container>
  );
}
