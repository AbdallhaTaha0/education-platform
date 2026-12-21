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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const res = await apiFetch<{ data: { notes: SyncedNote[]; bookmarked: boolean } }>(
        `/learning/courses/${encodeURIComponent(courseSlug)}/lessons/${encodeURIComponent(lessonId)}/notes`,
      );
      if (seq !== loadSeqRef.current) return;
      setNotes(res.data.notes);
      setBookmarked(res.data.bookmarked);
    } catch {
      // Ignore transient load error so player stays smooth.
    }
  }, [courseSlug, lessonId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleBookmark(): Promise<void> {
    const next = !bookmarked;
    setBookmarked(next);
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

  async function removeNote(noteId: string): Promise<void> {
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    try {
      await apiFetch(
        `/learning/courses/${encodeURIComponent(courseSlug)}/lessons/${encodeURIComponent(lessonId)}/notes/${encodeURIComponent(noteId)}`,
        { method: 'DELETE' },
      );
    } catch {
      await load();
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-surface p-4 text-start">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-ink">
          {ar ? 'ملاحظاتك المتزامنة على الدرس' : 'Synced Lesson Notes'}
        </h3>
        <button
          type="button"
          onClick={toggleBookmark}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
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
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            ar
              ? 'اكتب ملاحظة عند التوقيت الحالي للفيديو...'
              : 'Write a note at the current video timestamp...'
          }
          className={textInputClassName(false, 'flex-1 !py-2 text-sm')}
          maxLength={2000}
        />
        <Button type="submit" size="sm" disabled={busy || !body.trim()}>
          {ar ? 'حفظ' : 'Save'}
        </Button>
      </form>
      {error ? <Notice kind="error" inline>{error}</Notice> : null}

      {notes.length > 0 ? (
        <ul className="max-h-56 space-y-2 overflow-y-auto pt-1">
          {notes.map((n) => (
            <li
              key={n.id}
              className="flex items-start gap-2 rounded-xl border border-border/60 bg-canvas px-3 py-2 text-sm"
            >
              <button
                type="button"
                onClick={() => onSeek?.(n.timestampSeconds)}
                className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-interactive px-2 py-0.5 font-mono text-xs font-bold text-primary-strong hover:underline"
              >
                <IconClock size={11} />
                <span>{formatTs(n.timestampSeconds)}</span>
              </button>
              <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-ink">{n.body}</p>
              <button
                type="button"
                onClick={() => removeNote(n.id)}
                aria-label={ar ? 'حذف الملاحظة' : 'Delete note'}
                className="shrink-0 text-muted hover:text-rejected-fg"
              >
                <IconTrash size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
