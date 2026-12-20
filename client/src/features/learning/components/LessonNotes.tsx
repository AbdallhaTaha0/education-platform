import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { IconClock, IconClose, IconPlus } from '../../../components/ui/Icons';
import { textInputClassName } from '../../../components/ui/Field';
import { formatClock } from '../materials/duration';

export interface LessonNoteItem {
  id: string;
  seconds: number;
  text: string;
  createdAt: string;
}

const MAX_NOTES = 50;

function storageKey(userId: string, lessonId: string): string {
  return `fayq_lesson_notes_v1:${userId}:${lessonId}`;
}

function readNotes(userId: string | null | undefined, lessonId: string): LessonNoteItem[] {
  if (!userId) return [];
  try {
    const raw = window.localStorage.getItem(storageKey(userId, lessonId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LessonNoteItem =>
        item &&
        typeof item.id === 'string' &&
        typeof item.seconds === 'number' &&
        typeof item.text === 'string' &&
        typeof item.createdAt === 'string',
    );
  } catch {
    return [];
  }
}

function writeNotes(userId: string | null | undefined, lessonId: string, notes: LessonNoteItem[]): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(storageKey(userId, lessonId), JSON.stringify(notes.slice(0, MAX_NOTES)));
  } catch {
    /* ignore storage quota / private mode */
  }
}

export function LessonNotes({
  userId,
  lessonId,
  lang,
  getCurrentSeconds,
  onSeek,
  canSeek,
}: {
  userId: string | null | undefined;
  lessonId: string;
  lang: 'ar' | 'en';
  getCurrentSeconds: () => number;
  onSeek: (seconds: number) => void;
  canSeek: boolean;
}): JSX.Element {
  const ar = lang === 'ar';
  const [notes, setNotes] = useState<LessonNoteItem[]>(() => readNotes(userId, lessonId));
  const [draft, setDraft] = useState('');
  const [lastDeleted, setLastDeleted] = useState<LessonNoteItem | null>(null);

  useEffect(() => {
    setNotes(readNotes(userId, lessonId));
    setDraft('');
    setLastDeleted(null);
  }, [userId, lessonId]);

  function addNote(event: FormEvent): void {
    event.preventDefault();
    if (!userId) return;
    const text = draft.trim();
    if (!text) return;
    const seconds = Math.max(0, Math.floor(getCurrentSeconds()));
    const next: LessonNoteItem[] = [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        seconds,
        text: text.slice(0, 280),
        createdAt: new Date().toISOString(),
      },
      ...notes,
    ].slice(0, MAX_NOTES);
    setNotes(next);
    writeNotes(userId, lessonId, next);
    setDraft('');
  }

  function removeNote(noteId: string): void {
    if (!userId) return;
    const deleted = notes.find((n) => n.id === noteId) ?? null;
    const next = notes.filter((n) => n.id !== noteId);
    setNotes(next);
    writeNotes(userId, lessonId, next);
    setLastDeleted(deleted);
  }

  function undoDelete(): void {
    if (!userId || !lastDeleted) return;
    const next = [lastDeleted, ...notes.filter((n) => n.id !== lastDeleted.id)].slice(0, MAX_NOTES);
    setNotes(next);
    writeNotes(userId, lessonId, next);
    setLastDeleted(null);
  }

  return (
    <section
      data-testid="lesson-notes"
      aria-label={ar ? 'ملاحظاتك على الدرس' : 'Your lesson notes'}
      className="mt-4 rounded-card border border-border bg-surface p-4 text-start"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-ink sm:text-base">
          {ar ? 'ملاحظاتك على الدرس' : 'Your study notes'}
        </h3>
        <span className="text-xs font-semibold tabular-nums text-muted">
          {notes.length > 0
            ? ar
              ? `${notes.length} ملاحظة محفوظة`
              : `${notes.length} saved`
            : ar
              ? 'تُحفظ على جهازك مع توقيت الفيديو'
              : 'Saved on this device with video timestamp'}
        </span>
      </div>

      <form onSubmit={addNote} className="mt-3 flex flex-wrap gap-2">
        <input
          type="text"
          value={draft}
          maxLength={280}
          aria-label={ar ? 'اكتب ملاحظة على الدرس' : 'Write a lesson note'}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            ar
              ? 'اكتب ملاحظة سريعة عند اللحظة الحالية في الفيديو…'
              : 'Jot a quick note at the current video timestamp…'
          }
          disabled={!userId}
          data-testid="lesson-note-input"
          className={`${textInputClassName(false)} min-w-[200px] flex-1`}
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          disabled={!userId || !draft.trim()}
          data-testid="lesson-note-add"
        >
          <IconPlus size={15} />
          <span>{ar ? 'حفظ الملاحظة' : 'Save note'}</span>
        </Button>
      </form>

      {lastDeleted ? (
        <div
          role="status"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-strong bg-elevated px-3 py-2 text-xs font-semibold text-ink"
        >
          <span>{ar ? 'اتحذفت الملاحظة.' : 'Note deleted.'}</span>
          <button
            type="button"
            onClick={undoDelete}
            className="min-h-[36px] cursor-pointer rounded-control px-2.5 font-extrabold text-primary-strong underline underline-offset-4 hover:bg-interactive"
          >
            {ar ? 'تراجع' : 'Undo'}
          </button>
        </div>
      ) : null}

      {notes.length > 0 ? (
        <>
          {!canSeek ? (
            <p className="mt-2.5 text-xs text-muted">
              {ar ? 'شغّل الفيديو علشان تقدر تنتقل لتوقيت أي ملاحظة.' : 'Start the video to jump directly to a note timestamp.'}
            </p>
          ) : null}
          <ul className="mt-3 space-y-2">
          {notes.map((note) => (
            <li
              key={note.id}
              data-testid="lesson-note-item"
              className="flex items-start justify-between gap-2.5 rounded-control border border-border bg-field/70 px-3 py-2 text-sm"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <button
                  type="button"
                  disabled={!canSeek}
                  onClick={() => onSeek(note.seconds)}
                  dir="ltr"
                  title={ar ? 'انتقل للنقطة دي في الفيديو' : 'Jump to this timestamp'}
                  className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 rounded-full border border-primary/40 bg-primary/15 px-3 py-1 font-mono text-xs font-extrabold tabular-nums text-primary-strong transition-colors hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <IconClock size={12} />
                  <span>{formatClock(note.seconds)}</span>
                </button>
                <p className="min-w-0 flex-1 break-words py-1 text-ink">{note.text}</p>
              </div>
              <button
                type="button"
                aria-label={ar ? 'حذف الملاحظة' : 'Delete note'}
                onClick={() => removeNote(note.id)}
                className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted transition-colors hover:bg-interactive hover:text-error-fg"
              >
                <IconClose size={14} />
              </button>
            </li>
          ))}
        </ul>
        </>
      ) : null}
    </section>
  );
}
