import { Card } from '../../../components/ui/Card';
import { IconCheck, IconPackage, IconUser } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { publicHref } from '../../../seo/paths';
import { CourseCover } from '../../catalog/components/CourseCover';
import { formatEgp } from '../../catalog/types/models';
import type { SchoolPackage } from '../api';
import { GradeBadge } from '../GradeBadge';
import { displayDeadline, localizeTeachingMonth, resolvePublicSlots } from '../model';

interface PackageDetailsCardProps {
  pkg: SchoolPackage;
  slots: ReturnType<typeof resolvePublicSlots>;
  savingsPiastres: number;
  isPresale: boolean;
  studentSchoolYear: string | null;
  ownedSlotCourseIds: Set<string>;
  scopeMetaLine: string;
  hasReviewWarnings: boolean;
}

export function PackageDetailsCard({
  pkg,
  slots,
  savingsPiastres,
  isPresale,
  studentSchoolYear,
  ownedSlotCourseIds,
  scopeMetaLine,
  hasReviewWarnings,
}: PackageDetailsCardProps): JSX.Element {
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const presaleDisclosure = t.packagePresaleDisclosure.replace(
    '{endsAt}',
    displayDeadline(pkg.endsAt, lang),
  );

  return (
    <Card className="rounded-2xl border-border bg-surface !p-5 text-start sm:!p-6">
      <div className="relative mb-5 overflow-hidden rounded-xl">
        <CourseCover
          path={pkg.coverUrl}
          title={ar ? pkg.titleAr : pkg.titleEn}
          subtitle={pkg.subject ? (ar ? pkg.subject.nameAr : pkg.subject.nameEn) : null}
          priority
        />
      </div>
      <h1 className="text-balance text-2xl font-extrabold text-ink sm:text-3xl">
        {ar ? pkg.titleAr : pkg.titleEn}
      </h1>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-field px-3 py-1 font-bold tabular-nums text-ink">
          <IconPackage size={13} className="text-primary-strong" />
          <span>
            {ar
              ? `${slots.length === 1 ? 'دورة واحدة' : slots.length === 2 ? 'دورتان' : `${slots.length || 3} شهور`} · عملية شراء واحدة`
              : `${slots.length || 3} ${slots.length === 1 ? 'course' : 'months'} · One purchase`}
          </span>
        </span>
        {isPresale ? (
          <span className="inline-flex items-center rounded-full border border-pending-fg/40 bg-pending-bg px-3 py-1 font-bold text-pending-fg">
            {t.packagePresaleBadge}
          </span>
        ) : null}
        {savingsPiastres > 0 && pkg.available && !isPresale ? (
          <span
            data-testid="package-savings-badge"
            className="inline-flex items-center gap-1 rounded-full border border-success-fg/45 bg-success-bg px-3 py-1 font-extrabold tabular-nums text-success-fg"
          >
            {ar ? `وفّر ${formatEgp(savingsPiastres, 'ar')}` : `Save ${formatEgp(savingsPiastres, 'en')}`}
          </span>
        ) : null}
        {pkg.grade ? (
          <GradeBadge
            grade={pkg.grade}
            term={pkg.term}
            academicYear={pkg.academicYear}
            lang={lang}
            studentSchoolYear={studentSchoolYear}
            fullLabel
            showMismatchTag
            size="md"
          />
        ) : null}
        {pkg.subject ? (
          <span className="rounded-full border border-primary-strong/30 bg-selected px-3 py-1 font-bold text-primary-strong">
            {t.subject}: {ar ? pkg.subject.nameAr : pkg.subject.nameEn}
          </span>
        ) : null}
        {pkg.teacher ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 font-semibold text-ink">
            <IconUser size={13} className="text-muted" />
            <span>
              {t.teacher}: {ar ? pkg.teacher.nameAr : pkg.teacher.nameEn}
            </span>
          </span>
        ) : null}
      </div>
      <p className="mt-4 max-w-[65ch] text-base leading-relaxed text-muted">
        {!pkg.available
          ? ar
            ? 'هذه الباقة غير متاحة للاشتراك حاليًا.'
            : 'This package is no longer available for enrollment.'
          : ar
            ? pkg.descriptionAr
            : pkg.descriptionEn}
      </p>
      {pkg.teacher && (ar ? pkg.teacher.bioAr : pkg.teacher.bioEn) ? (
        <div className="mt-5 border-t border-border pt-4 text-sm leading-relaxed text-muted">
          <strong className="mb-1 flex items-center gap-1.5 text-ink">
            <IconUser size={15} className="text-primary-strong" />
            <span>{t.teacherBio}</span>
          </strong>
          <p className="m-0">{ar ? pkg.teacher.bioAr : pkg.teacher.bioEn}</p>
        </div>
      ) : null}

      <div className="mt-6 border-t border-border pt-5">
        <h2 className="text-base font-extrabold text-ink">
          {ar ? 'شهور ودورات الباقة' : 'Package months and courses'}
        </h2>
        {slots.length === 0 ? (
          <div className="mt-3">
            <Notice kind="info">
              {ar ? 'لا توجد شهور مدرجة في هذه الباقة حاليًا.' : 'No slots are currently listed in this package.'}
            </Notice>
          </div>
        ) : (
          <ol className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-field">
            {slots.map((slot, idx) => {
              const isAvailable = slot.state === 'AVAILABLE' && Boolean(slot.course);
              const isSlotOwned =
                isAvailable && slot.course ? ownedSlotCourseIds.has(slot.course.id) : false;
              const monthLabel = localizeTeachingMonth(slot.teachingMonth, lang) ?? slot.teachingMonth;
              return (
                <li key={slot.position} className="p-3.5 text-sm" aria-disabled={!isAvailable || undefined}>
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-primary-strong/30 bg-selected text-xs font-extrabold tabular-nums text-primary-strong">
                      {ar ? ['١', '٢', '٣'][idx] ?? idx + 1 : idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {isAvailable && slot.course ? (
                          <a
                            className="font-bold text-ink no-underline transition-colors hover:text-primary-strong"
                            href={publicHref('#/courses/' + encodeURIComponent(slot.course.slug), lang)}
                          >
                            {ar ? slot.course.titleAr : slot.course.titleEn}
                          </a>
                        ) : (
                          <span className="font-bold text-ink">
                            {monthLabel || (ar ? `الشهر ${slot.position}` : `Month ${slot.position}`)}
                            {scopeMetaLine ? <span className="font-normal text-muted"> · {scopeMetaLine}</span> : null}
                          </span>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isSlotOwned ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-success-fg/40 bg-success-bg px-2.5 py-0.5 text-xs font-extrabold text-success-fg">
                              <IconCheck size={12} />
                              <span>{ar ? 'مشترك' : 'Owned'}</span>
                            </span>
                          ) : null}
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                              isAvailable
                                ? 'border-success-fg/35 bg-success-bg text-success-fg'
                                : 'border-pending-fg/35 bg-pending-bg text-pending-fg'
                            }`}
                          >
                            {isAvailable ? t.packageSlotAvailable : t.packageSlotComingSoonHint}
                          </span>
                        </div>
                      </div>
                      {isAvailable && monthLabel ? (
                        <p className="mt-1 text-xs font-semibold text-muted">{monthLabel}</p>
                      ) : null}
                      {!isAvailable ? (
                        <div className="mt-2">
                          <Notice kind="info">
                            {ar
                              ? 'هذا الشهر لم يُنشر بعد — سيُفتح في حسابك تلقائيًا بمجرد نشره. يبقى موعد انتهاء الباقة ثابتًا دون تغيير.'
                              : 'This month is not published yet — it unlocks automatically in your account upon publication. The package end date stays the same.'}
                          </Notice>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {isPresale && pkg.available ? (
        <div className="mt-5" data-testid="package-presale-disclosure">
          <Notice kind="info">{presaleDisclosure}</Notice>
        </div>
      ) : null}

      {hasReviewWarnings ? (
        <div className="mt-5">
          <Notice kind="info">
            {ar
              ? 'لديك اشتراك نشط بالفعل في دورة أو أكثر ضمن هذه الباقة. يمكنك شراء الباقة بالسعر الموضّح، مع الاحتفاظ بأي مدة وصول أطول لديك.'
              : 'You already have access to some included courses. You may buy at the displayed price; existing longer access is preserved.'}
          </Notice>
        </div>
      ) : null}
    </Card>
  );
}
