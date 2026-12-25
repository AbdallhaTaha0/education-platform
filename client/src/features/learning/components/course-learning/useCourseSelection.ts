/** Manages merged live progress, selected lesson state, hash sync, auto-resume, and exit cleanup. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { selectedLessonHash } from '../../lessonLocation';
import { clear as clearSession } from '../../player/session';
import type { PlaybackController } from '../../hooks/useLearning';
import type { OutlinePayload } from '../../types/models';

export function useCourseSelection({
  data,
  loading,
  playback,
  initialLessonId,
  autoResume,
}: {
  data: OutlinePayload | null;
  loading: boolean;
  playback: PlaybackController;
  initialLessonId?: string | null;
  autoResume: boolean;
}) {
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(initialLessonId ?? null);
  const resumeRequested = useRef(false);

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

  useEffect(() => {
    if (sections === null) return;
    const flat = sections.flatMap((s) => s.lessons);
    const firstPlayable =
      flat.find((l) => l.playable && !l.completed && l.resumePositionSeconds > 0) ??
      flat.find((l) => l.playable && !l.completed) ??
      flat.find((l) => l.playable) ??
      null;
    setSelectedLessonId((current) =>
      flat.some((l) => l.lessonId === current && l.playable)
        ? current
        : (firstPlayable?.lessonId ?? null),
    );
  }, [sections]);

  useEffect(() => {
    if (!selectedLessonId || !sections?.some((s) => s.lessons.some((l) => l.lessonId === selectedLessonId && l.playable))) return;
    const next = selectedLessonHash(window.location.hash, selectedLessonId);
    if (next && next !== window.location.hash) {
      window.history.replaceState(window.history.state, '', next);
    }
  }, [selectedLessonId, sections]);

  useEffect(() => {
    if (!initialLessonId || !sections) return;
    const match = sections.flatMap((s) => s.lessons).find((l) => l.lessonId === initialLessonId && l.playable);
    if (match) setSelectedLessonId(match.lessonId);
  }, [initialLessonId, sections]);

  useEffect(() => {
    if (!autoResume || resumeRequested.current || !initialLessonId || loading || !sections) return;
    const lesson = sections.flatMap((s) => s.lessons).find((l) => l.lessonId === initialLessonId);
    if (!lesson?.playable) return;
    resumeRequested.current = true;
    setSelectedLessonId(lesson.lessonId);
    void playback.start(lesson.lessonId);
  }, [autoResume, initialLessonId, loading, sections, playback.start]);

  const releaseRef = useRef(playback.release);
  useEffect(() => { releaseRef.current = playback.release; }, [playback.release]);
  useEffect(() => () => { releaseRef.current(); clearSession(); }, []);

  const endRef = useRef(playback.end);
  useEffect(() => { endRef.current = playback.end; }, [playback.end]);
  useEffect(() => () => { void endRef.current({ keepalive: true }); }, []);
  useEffect(() => {
    const onPageHide = () => { void endRef.current({ keepalive: true }); };
    window.addEventListener('pagehide', onPageHide);
    return () => { window.removeEventListener('pagehide', onPageHide); };
  }, []);

  return { sections, selectedLessonId, setSelectedLessonId };
}
