import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { textInputClassName } from '../../../components/ui/Field';
import { IconBookmark, IconClock, IconTrash } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';

interface SyncedNote {
  id: string;
  timestampSeconds: number;
  body: string;
  createdAt: string;
}

function formatTs(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LessonNotesPanel({
  courseSlug,
  lessonId,
  getCurrentSeconds,
  onSeek,
}: {
  courseSlug: string;
  lessonId: string;
  getCurrentSeconds?: () => number;
  onSeek?: (seconds: number) => void;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [notes, setNotes] = useState<SyncedNote[]>([]);
  const [bookmarked, setBookmarked] = useState(false);
  const [body, setBody] = useState('');
  const [loadingNotes, setLoadingNotes] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ note: SyncedNote; timerId: number } | null>(null);
  const pendingDeleteRef = useRef<{ note: SyncedNote; timerId: number } | null>(null);
  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoadingNotes(true);
    setLoadError(false);
    try {
      const res = await apiFetch<{ data: { notes: SyncedNote[]; bookmarked: boolean } }>(
        `/learning/courses/${encodeURIComponent(courseSlug)}/lessons/${encodeURIComponent(lessonId)}/notes`,
      );
      if (seq !== loadSeqRef.current) return;
      setNotes(res.data.notes);
      setBookmarked(res.data.bookmarked);
      try {
        const raw = window.localStorage.getItem('fayq_lesson_bookmarks_v1');
        const list = raw ? (JSON.parse(raw) as unknown) : [];
        const next = new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
        if (res.data.bookmarked) next.add(lessonId);
        else next.delete(lessonId);
        window.localStorage.setItem('fayq_lesson_bookmarks_v1', JSON.stringify([...next]));
        window.dispatchEvent(new CustomEvent('fayq-lesson-bookmark', { detail: { lessonId, bookmarked: res.data.bookmarked } }));
      } catch {
        // Ignore storage errors.
      }
    } catch {
      if (seq === loadSeqRef.current) setLoadError(true);
    } finally {
      if (seq === loadSeqRef.current) setLoadingNotes(false);
    }
  }, [courseSlug, lessonId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<{ lessonId?: string; bookmarked?: boolean }>).detail;
      if (detail?.lessonId === lessonId && typeof detail.bookmarked === 'boolean') {
        setBookmarked(detail.bookmarked);
      }
    };
    window.addEventListener('fayq-lesson-bookmark', onSync);
    return () => window.removeEventListener('fayq-lesson-bookmark', onSync);
  }, [lessonId]);

  async function toggleBookmark(): Promise<void> {
    const next = !bookmarked;
    setBookmarked(next);
    const syncLocal = (val: boolean) => {
      try {
        const raw = window.localStorage.getItem('fayq_lesson_bookmarks_v1');
        const list = raw ? (JSON.parse(raw) as unknown) : [];
        const set = new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
        if (val) set.add(lessonId);
        else set.delete(lessonId);
        window.localStorage.setItem('fayq_lesson_bookmarks_v1', JSON.stringify([...set]));
        window.dispatchEvent(new CustomEvent('fayq-lesson-bookmark', { detail: { lessonId, bookmarked: val } }));
      } catch {
        // Ignore storage errors.
      }
    };
    syncLocal(next);
    try {
      await apiFetch(
        `/learning/courses/${encodeURIComponent(courseSlug)}/lessons/${encodeURIComponent(lessonId)}/bookmark`,
        {
          method: 'PUT',
          body: { bookmarked: next },
        },
      );
    } catch {
      setBookmarked(!next);
      syncLocal(!next);
    }
  }

  async function addNote(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    const liveSeconds = Math.max(0, Math.floor(getCurrentSeconds?.() ?? 0));
    try {
      const res = await apiFetch<{ data: { note: SyncedNote } }>(
        `/learning/courses/${encodeURIComponent(courseSlug)}/lessons/${encodeURIComponent(lessonId)}/notes`,
        {
          method: 'POST',
          body: {
            timestampSeconds: liveSeconds,
            body: trimmed,
          },
        },
      );
      setNotes((prev) => [...prev, res.data.note].sort((a, b) => a.timestampSeconds - b.timestampSeconds));
      setBody('');
    } catch {
      setError(
        ar
          ? 'تعذّر حفظ الملاحظة (قد تكون وصلت للحد الأقصى 50 ملاحظة للدرس).'
          : 'Could not save note (you may have reached the 50-note limit for this lesson).',
      );
    } finally {
      setBusy(false);
    }
  }

  const commitDelete = useCallback(
    async (noteId: string) => {
      try {
        await apiFetch(
          `/learning/courses/${encodeURIComponent(courseSlug)}/lessons/${encodeURIComponent(lessonId)}/notes/${encodeURIComponent(noteId)}`,
          { method: 'DELETE' },
        );
      } catch {
        await load();
      }
    },
    [courseSlug, lessonId, load],
  );

  function removeNote(noteId: string): void {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;
    if (pendingDeleteRef.current) {
      window.clearTimeout(pendingDeleteRef.current.timerId);
      const prevId = pendingDeleteRef.current.note.id;
      pendingDeleteRef.current = null;
      void commitDelete(prevId);
    }
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    const timerId = window.setTimeout(() => {
      if (pendingDeleteRef.current?.note.id === noteId) {
        pendingDeleteRef.current = null;
      }
      setPendingDelete((curr) => (curr?.note.id === noteId ? null : curr));
      void commitDelete(noteId);
    }, 5000);
    const entry = { note: target, timerId };
    pendingDeleteRef.current = entry;
    setPendingDelete(entry);
  }

  function undoDelete(): void {
    const current = pendingDeleteRef.current;
    if (!current) return;
    window.clearTimeout(current.timerId);
    pendingDeleteRef.current = null;
    setPendingDelete(null);
    setNotes((prev) => [...prev, current.note].sort((a, b) => a.timestampSeconds - b.timestampSeconds));
  }

  const commitDeleteRef = useRef(commitDelete);
  commitDeleteRef.current = commitDelete;

  useEffect(() => {
    return () => {
      const current = pendingDeleteRef.current;
      if (current) {
        window.clearTimeout(current.timerId);
        pendingDeleteRef.current = null;
        void commitDeleteRef.current(current.note.id);
      }
    };
  }, [courseSlug, lessonId]);

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-surface p-4 text-start">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-ink">
          {ar ? 'ملاحظاتك المتزامنة على الدرس' : 'Synced Lesson Notes'}
        </h3>
        <button
          type="button"
          aria-pressed={bookmarked}
          onClick={toggleBookmark}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
            bookmarked
              ? 'border-primary bg-primary/10 text-primary-strong'
              : 'border-border bg-canvas text-muted hover:text-ink'
          }`}
        >
          <IconBookmark size={13} />
          <span>
            {bookmarked
              ? ar ? 'تم الحفظ للمراجعة' : 'Bookmarked'
              : ar ? 'احفظ للمراجعة' : 'Bookmark lesson'}
          </span>
        </button>
      </div>

      <form onSubmit={addNote} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={body}
          aria-label={ar ? 'اكتب ملاحظة عند التوقيت الحالي للفيديو' : 'Write a note at the current video timestamp'}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            ar
              ? 'اكتب ملاحظة عند التوقيت الحالي للفيديو...'
              : 'Write a note at the current video timestamp...'
          }
          className={textInputClassName(false, 'min-h-[44px] flex-1 !py-2 text-sm')}
          maxLength={2000}
        />
        <Button type="submit" size="sm" disabled={busy || !body.trim()}>
          {ar ? 'حفظ' : 'Save'}
        </Button>
      </form>
      {error ? <Notice kind="error" inline>{error}</Notice> : null}
      {pendingDelete ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-border-strong bg-canvas px-3 py-2 text-xs text-ink"
        >
          <span>{ar ? 'تم حذف الملاحظة.' : 'Note deleted.'}</span>
          <Button type="button" size="sm" variant="secondary" onClick={undoDelete}>
            {ar ? 'تراجع' : 'Undo'}
          </Button>
        </div>
      ) : null}

      {loadingNotes ? (
        <p className="py-2 text-xs text-muted">{ar ? 'جاري تحميل الملاحظات...' : 'Loading notes...'}</p>
      ) : loadError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-muted">
          <span>{ar ? 'تعذّر تحميل ملاحظات الدرس.' : 'Could not load lesson notes.'}</span>
          <Button type="button" size="sm" variant="secondary" onClick={() => void load()}>
            {ar ? 'إعادة المحاولة' : 'Retry'}
          </Button>
        </div>
      ) : notes.length > 0 ? (
        <ul className="max-h-56 space-y-2 overflow-y-auto pt-1">
          {notes.map((n) => (
            <li
              key={n.id}
              className="flex items-start gap-2 rounded-xl border border-border/60 bg-canvas px-3 py-2 text-sm"
            >
              <button
                type="button"
                dir="ltr"
                onClick={() => onSeek?.(n.timestampSeconds)}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-md bg-interactive px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-primary-strong hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <IconClock size={12} />
                <span>{formatTs(n.timestampSeconds)}</span>
              </button>
              <p className="min-w-0 flex-1 whitespace-pre-wrap break-words py-2 text-ink">{n.body}</p>
              <button
                type="button"
                onClick={() => removeNote(n.id)}
                aria-label={ar ? 'حذف الملاحظة' : 'Delete note'}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:text-error-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <IconTrash size={15} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-1 text-xs text-muted">
          {ar
            ? 'لا توجد ملاحظات بعد — اكتب ملاحظة لحفظها عند التوقيت الحالي للفيديو ومراجعتها من أي جهاز.'
            : 'No notes yet — write a note to pin it to the current video timestamp and review it on any device.'}
        </p>
      )}
    </div>
  );
}
