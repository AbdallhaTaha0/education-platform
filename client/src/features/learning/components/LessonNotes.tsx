import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { IconClock, IconClose, IconPlus } from '../../../components/ui/Icons';
import { textInputClassName } from '../../../components/ui/Field';

export interface LessonNoteItem {
  id: string;
  seconds: number;
  text: string;
  createdAt: string;
}

const MAX_NOTES = 50;

function storageKey(lessonId: string): string {
  return `fayq_lesson_notes_v1:${lessonId}`;
}

function formatTimestamp(seconds: number): string {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function readNotes(lessonId: string): LessonNoteItem[] {
  try {
    const raw = window.localStorage.getItem(storageKey(lessonId));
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

function writeNotes(lessonId: string, notes: LessonNoteItem[]): void {
  try {
    window.localStorage.setItem(storageKey(lessonId), JSON.stringify(notes.slice(0, MAX_NOTES)));
  } catch {
    /* ignore storage quota / private mode */
  }
}

export function LessonNotes({
  lessonId,
  lang,
  getCurrentSeconds,
  onSeek,
  canSeek,
}: {
  lessonId: string;
  lang: 'ar' | 'en';
  getCurrentSeconds: () => number;
  onSeek: (seconds: number) => void;
  canSeek: boolean;
}): JSX.Element {
  const ar = lang === 'ar';
  const [notes, setNotes] = useState<LessonNoteItem[]>(() => readNotes(lessonId));
  const [draft, setDraft] = useState('');

  useEffect(() => {
    setNotes(readNotes(lessonId));
    setDraft('');
  }, [lessonId]);

  function addNote(event: FormEvent): void {
    event.preventDefault();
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
    writeNotes(lessonId, next);
    setDraft('');
  }

  function removeNote(noteId: string): void {
    const next = notes.filter((n) => n.id !== noteId);
    setNotes(next);
    writeNotes(lessonId, next);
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
              ? 'بتتحفظ على جهازك مع توقيت الفيديو'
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
          data-testid="lesson-note-input"
          className={`${textInputClassName(false)} min-w-[200px] flex-1`}
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          disabled={!draft.trim()}
          data-testid="lesson-note-add"
        >
          <IconPlus size={15} />
          <span>{ar ? 'حفظ الملاحظة' : 'Save note'}</span>
        </Button>
      </form>

      {notes.length > 0 ? (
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
                  className="mt-0.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-primary/40 bg-primary/15 px-2.5 py-0.5 font-mono text-xs font-extrabold tabular-nums text-primary-strong transition-colors hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <IconClock size={11} />
                  <span>{formatTimestamp(note.seconds)}</span>
                </button>
                <p className="min-w-0 flex-1 break-words text-ink">{note.text}</p>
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
      ) : null}
    </section>
  );
}
