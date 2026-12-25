import { IconBook, IconClock, IconUser } from '../../../components/ui/Icons';
import type { AccessMode } from '../../academic/model';
import { GradeBadge } from '../../academic/GradeBadge';

function accessModeLabel(mode: AccessMode | undefined, durationDays: number | null, ar: boolean): string {
  if (mode === 'UNTIL_REMOVAL') return ar ? 'بدون تاريخ انتهاء' : 'No expiry';
  if (mode === 'TERM_END') return ar ? 'حتى نهاية الترم' : 'Term end';
  if (mode === 'YEAR_END') return ar ? 'حتى نهاية السنة' : 'Year end';
  if (durationDays !== null) return ar ? 'مدة محددة' : 'Fixed duration';
  return ar ? 'اشتراك بمدة محددة' : 'Timed access';
}

export function PurchaseSnapshotBadges({
  grade,
  term,
  studentSchoolYear,
  subjectName,
  teacherName,
  accessMode,
  durationDays,
  ar,
  lang,
}: {
  grade?: string | null;
  term?: number | null;
  studentSchoolYear?: string | null;
  subjectName: string | null;
  teacherName: string | null;
  accessMode?: AccessMode;
  durationDays: number | null;
  ar: boolean;
  lang: 'ar' | 'en';
}): JSX.Element {
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {grade ? (
        <GradeBadge
          grade={grade}
          term={term}
          lang={lang}
          studentSchoolYear={studentSchoolYear}
          fullLabel
          showMismatchTag
          size="md"
        />
      ) : null}
      {subjectName ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/15 px-3 py-1 text-xs font-bold text-primary-strong sm:text-sm">
          <IconBook size={13} />
          <span>{subjectName}</span>
        </span>
      ) : null}
      {teacherName ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 text-xs font-semibold text-ink sm:text-sm">
          <IconUser size={13} />
          <span>{teacherName}</span>
        </span>
      ) : null}
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-field px-3 py-1 text-xs font-semibold text-ink/80 sm:text-sm">
        <IconClock size={13} />
        <span>{accessModeLabel(accessMode, durationDays, ar)}</span>
      </span>
    </div>
  );
}
