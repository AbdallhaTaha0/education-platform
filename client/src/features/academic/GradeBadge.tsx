import type { Lang } from '../../i18n';
import { publicHref } from '../../seo/paths';
import { IconAlert, IconArrowEnd } from '../../components/ui/Icons';
import {
  gradeFullLabel,
  gradeLabel,
  gradeMismatchInfo,
  normalizeGrade,
  type CanonicalGrade,
} from './model';

function gradePaletteClasses(grade: CanonicalGrade | null, overlay: boolean): string {
  if (overlay) {
    if (grade === 'FIRST_SECONDARY') {
      return 'border-success-fg/75 bg-canvas/95 text-success-fg shadow-rest backdrop-blur-md';
    }
    if (grade === 'SECOND_SECONDARY') {
      return 'border-info-fg/75 bg-canvas/95 text-info-fg shadow-rest backdrop-blur-md';
    }
    return 'border-border-strong bg-canvas/95 text-ink shadow-rest backdrop-blur-md';
  }
  if (grade === 'FIRST_SECONDARY') {
    return 'border-success-fg/55 bg-success-bg text-success-fg';
  }
  if (grade === 'SECOND_SECONDARY') {
    return 'border-info-fg/55 bg-info-bg text-info-fg';
  }
  return 'border-border-strong bg-elevated text-ink';
}

export function GradeBadge({
  grade,
  lang,
  term,
  academicYear,
  studentSchoolYear,
  size = 'sm',
  fullLabel = false,
  showMismatchTag = false,
  overlay = false,
  className = '',
}: {
  grade: string | null | undefined;
  lang: Lang;
  term?: number | null;
  academicYear?: string | null;
  studentSchoolYear?: string | null;
  size?: 'sm' | 'md';
  fullLabel?: boolean;
  showMismatchTag?: boolean;
  overlay?: boolean;
  className?: string;
}): JSX.Element | null {
  if (!grade) return null;
  const ar = lang === 'ar';
  const normalized = normalizeGrade(grade);
  const mismatch = showMismatchTag ? gradeMismatchInfo(studentSchoolYear, grade) : null;
  const text = fullLabel ? gradeFullLabel(grade, lang) : gradeLabel(grade, lang);
  const sizeClass =
    size === 'md'
      ? 'px-3 py-1 text-xs font-extrabold sm:text-sm'
      : 'px-2.5 py-0.5 text-xs font-extrabold';

  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <span
        data-grade-badge={normalized ?? 'OTHER'}
        className={`inline-flex items-center gap-1.5 rounded-lg border tabular-nums ${sizeClass} ${gradePaletteClasses(normalized, overlay)}`}
      >
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-current opacity-85" />
        <span>
          {text}
          {term ? ` · ${ar ? 'ترم' : 'Term'} ${term}` : ''}
          {academicYear ? ` · ${academicYear}` : ''}
        </span>
      </span>
      {mismatch ? (
        <span
          data-testid="grade-mismatch-tag"
          className="inline-flex items-center gap-1 rounded-lg border border-error-fg/55 bg-error-bg px-2.5 py-0.5 text-xs font-extrabold text-error-fg"
        >
          <IconAlert size={12} />
          <span>{ar ? 'ليس صفك' : 'Not your grade'}</span>
        </span>
      ) : null}
    </span>
  );
}

export function GradeMismatchBanner({
  studentGrade,
  targetGrade,
  itemType = 'course',
  lang,
  onBrowseOwnGrade,
  className = '',
}: {
  studentGrade: CanonicalGrade;
  targetGrade: CanonicalGrade;
  itemType?: 'course' | 'package';
  lang: Lang;
  onBrowseOwnGrade?: () => void;
  className?: string;
}): JSX.Element {
  const ar = lang === 'ar';
  const itemAr = itemType === 'package' ? 'هذه الباقة' : 'هذا الكورس';
  const itemEn = itemType === 'package' ? 'this package' : 'this course';
  const ownHref = publicHref(`#/courses?grade=${encodeURIComponent(studentGrade)}`, lang);

  return (
    <div
      role="alert"
      data-testid="grade-mismatch-banner"
      className={`rounded-xl border-2 border-error-fg/60 bg-error-bg/95 p-4 text-start text-ink shadow-rest ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-error-fg/40 bg-surface text-error-fg">
          <IconAlert size={16} />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-extrabold text-error-fg sm:text-base">
            {ar
              ? `تنبيه مهم: ${itemAr} ليس لسنتك الدراسية!`
              : `Important warning: ${itemEn} is not for your grade!`}
          </p>
          <p className="text-xs leading-relaxed text-ink sm:text-sm">
            {ar ? (
              <>
                {itemAr} مخصّص لـ{' '}
                <strong className="font-extrabold text-error-fg">
                  {gradeFullLabel(targetGrade, lang)}
                </strong>
                ، بينما صفك الدراسي المسجّل في حسابك هو{' '}
                <strong className="font-extrabold text-ink">
                  {gradeFullLabel(studentGrade, lang)}
                </strong>
                . إذا كنت تريد المتابعة، ستحتاج لتأكيد ذلك عبر 3 خطوات متتالية قبل الخصم.
              </>
            ) : (
              <>
                {itemEn.charAt(0).toUpperCase() + itemEn.slice(1)} is designed for{' '}
                <strong className="font-extrabold text-error-fg">
                  {gradeFullLabel(targetGrade, lang)}
                </strong>
                , while your registered grade is{' '}
                <strong className="font-extrabold text-ink">
                  {gradeFullLabel(studentGrade, lang)}
                </strong>
                . Proceeding requires 3 explicit confirmation steps before charging your wallet.
              </>
            )}
          </p>
          {onBrowseOwnGrade ? (
            <button
              type="button"
              onClick={onBrowseOwnGrade}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-bold text-ink transition-colors hover:border-primary-strong hover:text-primary-strong"
            >
              <span>
                {ar
                  ? `عرض كورسات ${gradeLabel(studentGrade, lang)}`
                  : `Browse ${gradeLabel(studentGrade, lang)} courses`}
              </span>
              <IconArrowEnd size={14} />
            </button>
          ) : (
            <a
              href={ownHref}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-bold text-ink no-underline transition-colors hover:border-primary-strong hover:text-primary-strong"
            >
              <span>
                {ar
                  ? `عرض كورسات ${gradeLabel(studentGrade, lang)}`
                  : `Browse ${gradeLabel(studentGrade, lang)} courses`}
              </span>
              <IconArrowEnd size={14} />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
