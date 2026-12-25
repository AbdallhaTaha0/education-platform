import { useEffect, type MutableRefObject } from 'react';
import { ApiError } from '../../../../auth';
import { syncLessonMedia } from '../../api/client';

interface UseMediaPollingOptions {
  lessonId: string;
  mediaStatus: string | null;
  phase: string | null;
  busy: boolean;
  syncInFlight: MutableRefObject<boolean>;
  changed: MutableRefObject<() => Promise<void>>;
  setPhase: (phase: string | null) => void;
  setChecking: (checking: boolean) => void;
  setError: (error: string | null) => void;
}

export function useMediaPolling({
  lessonId,
  mediaStatus,
  phase,
  busy,
  syncInFlight,
  changed,
  setPhase,
  setChecking,
  setError,
}: UseMediaPollingOptions): void {
  useEffect(() => {
    if (
      busy ||
      phase === 'ready' ||
      phase === 'failed' ||
      (phase !== 'syncing' && mediaStatus !== 'PROCESSING' && mediaStatus !== 'UPLOADED')
    ) {
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const schedule = (delay: number) => {
      if (live) timer = setTimeout(() => void poll(), delay);
    };
    async function poll(): Promise<void> {
      if (!live) return;
      if (document.hidden || syncInFlight.current) {
        schedule(3000);
        return;
      }
      syncInFlight.current = true;
      setChecking(true);
      try {
        const status = await syncLessonMedia(lessonId);
        if (!live) return;
        failures = 0;
        setError(null);
        if (status === 'READY' || status === 'FAILED' || status === 'DELETION_FAILED') {
          setPhase(status === 'READY' ? 'ready' : 'failed');
          await changed.current();
          return;
        }
        setPhase('syncing');
      } catch (err) {
        if (!live) return;
        failures += 1;
        setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
        if (err instanceof ApiError && [401, 403, 404].includes(err.status)) return;
      } finally {
        syncInFlight.current = false;
        if (live) setChecking(false);
      }
      schedule(failures ? Math.min(3000 * 2 ** failures, 30000) : 3000);
    }
    schedule(0);
    return () => {
      live = false;
      clearTimeout(timer);
      setChecking(false);
    };
  }, [lessonId, mediaStatus, phase, busy, syncInFlight, changed, setPhase, setChecking, setError]);
}
