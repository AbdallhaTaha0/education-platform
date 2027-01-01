import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card } from '../../../components/ui/Card';
import { StatusBadge } from '../../../components/ui/Dialog';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import { IconPlus, IconSearch } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { scrollSmoothIfAllowed } from '../../../utils/scroll';
import { OrderingControls } from '../components/OrderingControls';
import { createLesson, patchLesson, reorderLessons } from '../api/client';
import type { AdminLesson } from '../types/models';
import { MediaUploader } from './MediaUploader';
import { AdminAssessmentPanel } from '../../assessments/AdminAssessmentPanel';
import { AdminLessonMaterials } from '../../learning/materials/AdminLessonMaterials';
import { DeletionPanel } from './DeletionPanel';
import { businessState } from '../../../components/ui/AdminNavigation';
import { EntityRename } from './EntityRename';
import { useUnsavedChanges, useConfirmNavigation } from '../../../components/ui/UnsavedChanges';

function mediaTone(status: string | undefined): 'success' | 'pending' | 'error' | 'info' {
  if (status === 'READY') return 'success';
  if (status === 'PROCESSING' || status === 'UPLOAD_PENDING' || status === 'DELETION_PENDING') {
    return 'pending';
  }
  if (status === 'FAILED' || status === 'DELETION_FAILED') return 'error';
  return 'info';
}

export function LessonList({
  sectionId,
  lessons,
  onChanged,
  blockedReason,
  additionBlockedReason,
  workspaceMode = 'video',
  initialLessonId,
  initialAssessmentId,
  initialSubmissionId,
}: {
  sectionId: string;
  lessons: AdminLesson[];
  onChanged: () => Promise<void>;
  blockedReason?: string;
  additionBlockedReason?: string;
  workspaceMode?: 'video' | 'assessments' | 'materials';
  initialLessonId?: string;
  initialAssessmentId?: string;
  initialSubmissionId?: string;
}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(() =>
    initialLessonId && lessons.some((l) => l.id === initialLessonId)
      ? initialLessonId
      : (lessons[0]?.id ?? ''),
  );
  useEffect(() => {
    if (initialLessonId && lessons.some((l) => l.id === initialLessonId)) {
      setSelected(initialLessonId);
    }
  }, [initialLessonId, lessons]);
  const [search, setSearch] = useState('');
  const [revealCreated, setRevealCreated] = useState<string | null>(null);
  const editorRef = useRef<HTMLUListElement>(null);
  const addRef = useRef<HTMLDetailsElement>(null);
  const confirmLeave = useConfirmNavigation();
  const selectedLesson = lessons.find((l) => l.id === selected) ?? lessons[0];
  const selectedId = selectedLesson?.id ?? '';

  useEffect(() => {
    if (selected !== selectedId) setSelected(selectedId);
  }, [selected, selectedId]);

  useEffect(() => {
    if (revealCreated && lessons.some((l) => l.id === revealCreated)) {
      setSelected(revealCreated);
      setSearch('');
    }
  }, [lessons, revealCreated]);

  useEffect(() => {
    if (!revealCreated || selectedId !== revealCreated) return;
    if (addRef.current) addRef.current.open = false;
    editorRef.current?.focus({ preventScroll: true });
    scrollSmoothIfAllowed(editorRef.current, { block: 'start' });
    setRevealCreated(null);
  }, [revealCreated, selectedId]);

  const filtered = lessons.filter((l) =>
    `${l.titleAr} ${l.titleEn}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const selectionOutsideResults = Boolean(
    search.trim() && selectedLesson && !filtered.some((l) => l.id === selectedId),
  );
  useUnsavedChanges(
    !!(titleAr || titleEn),
    ar
      ? 'اسم الدرس الجديد لسه ما اتحفظش. متأكد إنك عايز تخرج؟'
      : 'The new lesson name is unsaved. Leave without saving?',
  );

  async function submit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (busy || additionBlockedReason || !e.currentTarget.reportValidity()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createLesson(sectionId, { titleAr, titleEn });
      setRevealCreated(created.id);
      setTitleAr('');
      setTitleEn('');
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  async function move(index: number, delta: -1 | 1): Promise<void> {
    if (busy || blockedReason) return;
    const ids = lessons.map((l) => l.id);
    const next = index + delta;
    if (next < 0 || next >= ids.length) return;
    const reordered = [...ids];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(next, 0, moved as string);
    setError(null);
    setBusy(true);
    try {
      await reorderLessons(sectionId, reordered as string[]);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      {error !== null ? <Notice kind="error">{localizeCode(t, error)}</Notice> : null}

      {lessons.length > 4 || search.trim().length > 0 ? (
        <div className="mt-4 mb-3">
          <Field
            id={`lesson-search-${sectionId}`}
            label={ar ? 'ابحث عن درس' : 'Find a lesson'}
            startAdornment={<IconSearch size={16} />}
            className="!mb-0"
          >
            <input
              id={`lesson-search-${sectionId}`}
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
              className={adornedInputClassName()}
            />
          </Field>
        </div>
      ) : null}

      <PaginatedCollection
        as="ul"
        id={`lessons-${sectionId}`}
        resetKey={search}
        revealIndex={filtered.findIndex((l) => l.id === selectedId)}
        className="grid gap-2.5 sm:grid-cols-2"
        disabled={busy}
      >
        {filtered.map((l) => {
          const active = l.id === selectedLesson?.id;
          return (
            <li key={l.id}>
              <Button
                unstyled
                variant="secondary"
                aria-pressed={active}
                aria-controls={`lesson-workspace-${sectionId}`}
                disabled={busy}
                className={`min-h-[56px] w-full rounded-control border p-3 text-start transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
                  active
                    ? 'border-admin bg-admin-selected text-ink'
                    : 'border-border bg-field/50 text-ink hover:border-admin-border'
                }`}
                onClick={() => {
                  if (l.id !== selectedLesson?.id) {
                  void confirmLeave().then((ok) => {
                    if (ok) setSelected(l.id);
                  });
                }
                }}
              >
                <span className="flex min-w-0 items-start gap-2 font-bold tabular-nums">
                  <span dir="ltr" className={`shrink-0 ${active ? 'text-admin' : 'text-muted'}`}>#{l.position}</span>
                  <span className="min-w-0 break-words">{ar ? l.titleAr : l.titleEn}</span>
                </span>
                <span className="mt-1 block text-xs text-muted">
                  {t.mediaStatusLabel}: {l.media ? businessState(l.media.status, ar) : '—'}
                </span>
              </Button>
            </li>
          );
        })}
      </PaginatedCollection>

      {!filtered.length ? (
        <p className="my-3 text-sm text-muted">{ar ? 'مفيش دروس مطابقة للبحث.' : 'No matching lessons.'}</p>
      ) : null}
      {selectionOutsideResults ? (
        <p
          role="status"
          className="my-3 rounded-control border border-info-fg bg-info-bg p-3 text-sm text-info-fg"
        >
          {ar
            ? 'الدرس المفتوح دلوقتي مش ضمن نتائج البحث. امسح البحث أو اختار درس تاني.'
            : 'The open lesson is outside the search results. Clear the search or choose another lesson to switch editors.'}
        </p>
      ) : null}

      <ul
        ref={editorRef}
        tabIndex={-1}
        id={`lesson-workspace-${sectionId}`}
        className="mt-4 scroll-mt-24 space-y-3"
        data-testid="selected-lesson-editor"
      >
        {lessons.map((l, i) =>
          l.id === selectedLesson?.id ? (
            <li key={l.id} className="rounded-xl border border-border bg-field/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
                <span className="flex min-w-0 items-center gap-2 text-base font-extrabold tabular-nums text-ink">
                  <span dir="ltr" className="shrink-0 text-admin">#{l.position}</span>
                  <span className="min-w-0">{ar ? l.titleAr : l.titleEn}</span>
                </span>
                {workspaceMode === 'video' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <EntityRename
                      titleAr={l.titleAr}
                      titleEn={l.titleEn}
                      blockedReason={blockedReason}
                      onSave={async (body) => {
                        await patchLesson(l.id, body);
                        await onChanged();
                      }}
                    />
                    <OrderingControls
                      onMoveUp={() => void move(i, -1)}
                      onMoveDown={() => void move(i, 1)}
                      upDisabled={i === 0}
                      downDisabled={i === lessons.length - 1}
                      busy={busy}
                      blockedReason={blockedReason}
                    />
                  </div>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
                <span>{t.mediaStatusLabel}:</span>
                {l.media ? (
                  <StatusBadge
                    tone={mediaTone(l.media.status)}
                    text={businessState(l.media.status, ar)}
                  />
                ) : (
                  <span className="font-semibold">—</span>
                )}
              </div>

              {workspaceMode === 'video' ? (
                <>
                  <MediaUploader
                    lessonId={l.id}
                    mediaStatus={l.media?.status ?? null}
                    isFreePreview={Boolean(l.isFreePreview)}
                    onChanged={onChanged}
                    blockedReason={additionBlockedReason}
                    canReplace={!blockedReason}
                  />
                  <DeletionPanel
                    kind="lessons"
                    targetId={l.id}
                    entityName={ar ? l.titleAr : l.titleEn}
                    expectedConfirmation={l.id}
                    onChanged={onChanged}
                  />
                </>
              ) : workspaceMode === 'materials' ? (
                <AdminLessonMaterials lessonId={l.id} blockedReason={blockedReason} />
              ) : (
                <AdminAssessmentPanel lessonId={l.id} initiallyOpen initialAssessmentId={initialAssessmentId} initialSubmissionId={initialSubmissionId} />
              )}
            </li>
          ) : null,
        )}
      </ul>

      {workspaceMode === 'video' ? (
        <details
          ref={addRef}
          className="mt-5 rounded-xl border border-border bg-field/40 p-4"
          data-testid="add-lesson-form"
          open={lessons.length === 0 ? true : undefined}
        >
          <summary className="cursor-pointer font-extrabold text-ink">{t.actionAddLesson}</summary>
          <form
            onSubmit={(e) => void submit(e)}
            noValidate
            className="mt-3 grid grid-cols-2 gap-3 max-sm:grid-cols-1"
          >
            <Field id={`les-ta-${sectionId}`} label={t.fieldTitleAr} className="!mb-0">
              <input
                id={`les-ta-${sectionId}`}
                disabled={busy || !!additionBlockedReason}
                maxLength={300}
                required
                className={textInputClassName(false)}
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
              />
            </Field>
            <Field id={`les-te-${sectionId}`} label={t.fieldTitleEn} className="!mb-0">
              <input
                id={`les-te-${sectionId}`}
                disabled={busy || !!additionBlockedReason}
                maxLength={300}
                dir="ltr"
                required
                className={textInputClassName(false)}
                value={titleEn}
                onChange={(e) => setTitleEn(e.target.value)}
              />
            </Field>
            <div className="col-span-2 max-sm:col-span-1">
              <FormActions className="mt-1">
                <Button
                  type="submit"
                  variant="admin"
                  disabled={busy || !!additionBlockedReason}
                  disabledReason={additionBlockedReason}
                >
                  <IconPlus size={16} />
                  <span>{t.actionAddLesson}</span>
                </Button>
              </FormActions>
            </div>
          </form>
        </details>
      ) : null}
    </div>
  );
}

export function LessonEditorCard({
  sectionId,
  lessons,
  onChanged,
}: {
  sectionId: string;
  lessons: AdminLesson[];
  onChanged: () => Promise<void>;
}): JSX.Element {
  return (
    <Card className="mt-2">
      <LessonList sectionId={sectionId} lessons={lessons} onChanged={onChanged} />
    </Card>
  );
}
