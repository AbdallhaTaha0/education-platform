import { useEffect, useRef, useState } from 'react';
import { useLang } from '../../../i18n';
import { useConfirmNavigation } from '../../../components/ui/UnsavedChanges';
import { Button } from '../../../components/ui/Button';
import { PaginatedCollection } from '../../../components/ui/Pagination';
import { Field, adornedInputClassName } from '../../../components/ui/Field';
import { IconCourses, IconSearch } from '../../../components/ui/Icons';
import { scrollSmoothIfAllowed } from '../../../utils/scroll';
import type { AdminCourseDetail } from '../types/models';
import { LessonList } from './LessonEditor';
import { SectionEditor } from './SectionEditor';
import { DeletionPanel } from './DeletionPanel';

export function CourseContentWorkspace({
  course,
  mode,
  onChanged,
  blockedReason,
  additionBlockedReason,
  initialSectionId,
  initialLessonId,
  initialAssessmentId,
  initialSubmissionId,
  onSectionChange,
}: {
  course: AdminCourseDetail;
  mode: 'video' | 'assessments' | 'materials';
  onChanged: () => Promise<void>;
  blockedReason?: string;
  additionBlockedReason?: string;
  initialSectionId?: string;
  initialLessonId?: string;
  initialAssessmentId?: string;
  initialSubmissionId?: string;
  onSectionChange?: (sectionId: string) => void;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const confirmLeave = useConfirmNavigation();
  const [selected, setSelected] = useState(() =>
    initialSectionId && course.sections.some((s) => s.id === initialSectionId)
      ? initialSectionId
      : (course.sections[0]?.id ?? ''),
  );
  useEffect(() => {
    if (initialSectionId && course.sections.some((s) => s.id === initialSectionId)) {
      setSelected(initialSectionId);
    }
  }, [initialSectionId, course.sections]);
  const [search, setSearch] = useState('');
  const [createdSection, setCreatedSection] = useState<string | null>(null);
  const sectionHeading = useRef<HTMLHeadingElement>(null);
  const sections = course.sections.filter((s) =>
    `${s.titleAr} ${s.titleEn} ${s.lessons.map((l) => `${l.titleAr} ${l.titleEn}`).join(' ')}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const section = course.sections.find((s) => s.id === selected) ?? course.sections[0];
  const selectedId = section?.id ?? '';
  useEffect(() => {
    if (selectedId && onSectionChange) onSectionChange(selectedId);
  }, [selectedId, onSectionChange]);
  const selectionOutsideResults = Boolean(
    search.trim() && section && !sections.some((s) => s.id === selectedId),
  );
  const totalLessons = course.sections.reduce((sum, s) => sum + s.lessons.length, 0);

  useEffect(() => {
    if (selected !== selectedId) setSelected(selectedId);
  }, [selected, selectedId]);

  useEffect(() => {
    if (!createdSection || !course.sections.some((s) => s.id === createdSection)) return;
    setSelected(createdSection);
    setSearch('');
    if (selectedId !== createdSection) return;
    sectionHeading.current?.focus({ preventScroll: true });
    scrollSmoothIfAllowed(sectionHeading.current, { block: 'center' });
    setCreatedSection(null);
  }, [createdSection, course.sections, selectedId]);

  return (
    <div data-testid="course-content-workspace">
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted tabular-nums">
        <IconCourses size={16} className="text-admin" />
        <span>
          {course.sections.length} {ar ? 'أقسام' : 'sections'} · {totalLessons}{' '}
          {ar ? 'دروس' : 'lessons'} ·{' '}
          {ar ? 'اختر القسم ثم الدرس للعمل عليه.' : 'Choose a section, then a lesson to work on.'}
        </span>
      </p>

      {mode === 'video' ? (
        <details
          className="mb-5 rounded-xl border border-border bg-field/50 p-4"
          data-testid="manage-sections"
          open={course.sections.length === 0 ? true : undefined}
        >
          <summary className="cursor-pointer font-extrabold text-ink">
            {ar ? 'إضافة الأقسام وتعديل ترتيبها' : 'Add sections & edit their order'}
          </summary>
          <SectionEditor
            courseId={course.id}
            sections={course.sections}
            onChanged={onChanged}
            onCreated={setCreatedSection}
            blockedReason={blockedReason}
          />
        </details>
      ) : null}

      {course.sections.length > 3 || search.trim().length > 0 ? (
        <div className="mb-4">
          <Field
            id="section-workspace-search"
            label={ar ? 'ابحث باسم القسم أو اسم درس جواه' : 'Find a section or its lessons'}
            startAdornment={<IconSearch size={16} />}
            className="!mb-0"
          >
            <input
              id="section-workspace-search"
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
              className={adornedInputClassName()}
            />
          </Field>
        </div>
      ) : null}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label={ar ? 'أقسام الكورس' : 'Course sections'} className="min-w-0">
          <PaginatedCollection id="course-sections" resetKey={search} className="space-y-2">
            {sections.map((s) => {
              const active = s.id === section?.id;
              return (
                <Button
                  key={s.id}
                  variant="secondary"
                  unstyled
                  aria-pressed={active}
                  aria-controls="selected-section-workspace"
                  className={`min-h-[48px] w-full break-words rounded-control border p-3 text-start transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
                    active
                      ? 'border-admin bg-admin-selected text-ink'
                      : 'border-border bg-surface text-ink hover:border-admin-border'
                  }`}
                  onClick={() => {
                    if (s.id !== section?.id) {
                      void confirmLeave().then((ok) => {
                        if (ok) setSelected(s.id);
                      });
                    }
                  }}
                >
                  <span className="flex min-w-0 items-start gap-2 font-bold tabular-nums">
                    <span dir="ltr" className={`shrink-0 ${active ? 'text-admin' : 'text-muted'}`}>#{s.position}</span>
                    <span className="min-w-0">{ar ? s.titleAr : s.titleEn}</span>
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-muted">
                    {s.lessons.length} {ar ? 'دروس' : 'lessons'}
                  </span>
                </Button>
              );
            })}
          </PaginatedCollection>
          {search.trim() && !sections.length ? (
            <p className="mt-3 text-sm text-muted">{ar ? 'لا توجد أقسام مطابقة للبحث.' : 'No matching sections.'}</p>
          ) : null}
        </nav>

        <section
          id="selected-section-workspace"
          className="min-w-0 rounded-2xl border border-border bg-surface p-4 sm:p-5"
        >
          {selectionOutsideResults ? (
            <p
              role="status"
              className="mb-3 rounded-control border border-info-fg bg-info-bg p-3 text-sm text-info-fg"
            >
              {ar
                ? 'القسم المفتوح دلوقتي مش ظاهر في نتائج البحث. امسح البحث أو اختار قسم تاني من النتائج.'
                : 'The open section is outside the search results. Clear the search or choose another result to switch sections.'}
            </p>
          ) : null}
          {section ? (
            <>
              <h3 ref={sectionHeading} tabIndex={-1} className="flex min-w-0 items-center gap-2.5 text-xl font-extrabold tabular-nums text-ink">
                <span dir="ltr" className="shrink-0 text-admin">#{section.position}</span>
                <span className="min-w-0">{ar ? section.titleAr : section.titleEn}</span>
              </h3>
              <LessonList
                key={`${section.id}-${mode}`}
                sectionId={section.id}
                lessons={section.lessons}
                onChanged={onChanged}
                blockedReason={blockedReason}
                additionBlockedReason={additionBlockedReason}
                workspaceMode={mode}
                initialLessonId={initialLessonId}
                initialAssessmentId={initialAssessmentId}
                initialSubmissionId={initialSubmissionId}
              />
              {mode === 'video' ? (
                <DeletionPanel
                  kind="sections"
                  targetId={section.id}
                  expectedConfirmation={section.id}
                  entityName={ar ? section.titleAr : section.titleEn}
                  onChanged={onChanged}
                />
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted">{ar ? 'أضف أول قسم للبدء.' : 'Add the first section to begin.'}</p>
          )}
        </section>
      </div>
    </div>
  );
}
