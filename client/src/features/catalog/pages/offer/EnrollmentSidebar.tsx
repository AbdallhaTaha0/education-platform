import { useRef } from 'react';
import { publicHref } from '../../../../seo/paths';
import { Card } from '../../../../components/ui/Card';
import { IconArrowEnd, IconCheck, IconSpark } from '../../../../components/ui/Icons';
import { Notice } from '../../../../components/ui/Notice';
import { PriceDisplay } from '../../components/PriceDisplay';
import { formatEgp, type PublicCourse, type PublicPlan } from '../../types/models';
import { displayDeadline, gradeMismatchInfo } from '../../../academic/model';
import { GradeMismatchBanner } from '../../../academic/GradeBadge';
import type { Lang, Strings } from '../../../../i18n';

interface EnrollmentSidebarProps {
  course: PublicCourse;
  activePlan: PublicPlan | null;
  selectedPlanId: string;
  onSelectPlan: (planId: string) => void;
  owned: boolean;
  ownershipChecking: boolean;
  userRole: string | undefined;
  studentSchoolYear: string | null | undefined;
  lang: Lang;
  t: Strings;
  hasPreview?: boolean;
  onJumpToPreview?: () => void;
}

function getPlanTitle(p: PublicPlan, ar: boolean): string {
  if (p.currentPricePiastres === 0) {
    if (p.durationDays !== null) {
      return ar ? `خطة مجانية · ${p.durationDays} يوم` : `Free plan · ${p.durationDays} days`;
    }
    if (p.accessMode === 'UNTIL_REMOVAL') {
      return ar ? 'خطة مجانية · وصول مفتوح' : 'Free plan · Open access';
    }
    return ar ? 'خطة مجانية' : 'Free plan';
  }
  if (p.accessMode === 'UNTIL_REMOVAL') {
    return ar ? 'وصول مفتوح دون تاريخ انتهاء' : 'Open access (no expiry)';
  }
  if (p.durationDays !== null) {
    return ar
      ? `اشتراك كامل · ${p.durationDays} يوم`
      : `Full access · ${p.durationDays} days`;
  }
  if (p.accessEndsAt) {
    return ar ? 'وصول حتى موعد الانتهاء المحدد' : 'Access until fixed end date';
  }
  return ar ? 'خطة اشتراك' : 'Enrollment plan';
}

function getPlanSubtitle(p: PublicPlan, ar: boolean): string {
  if (p.currentPricePiastres === 0) {
    return ar
      ? 'دخول مجاني للمحتوى المتاح داخل الكورس'
      : 'Free enrollment to all included course lessons';
  }
  return ar
    ? 'وصول كامل لكل الدروس والملفات والكويزات'
    : 'Full access to all lessons, notes & quizzes';
}

export function EnrollmentSidebar({
  course,
  activePlan,
  onSelectPlan,
  owned,
  ownershipChecking,
  userRole,
  studentSchoolYear,
  lang,
  t,
  hasPreview,
  onJumpToPreview,
}: EnrollmentSidebarProps): JSX.Element {
  const ar = lang === 'ar';
  const planRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const mismatch =
    !owned && userRole === 'STUDENT'
      ? gradeMismatchInfo(studentSchoolYear, course.academic?.grade)
      : null;

  return (
    <aside className="min-w-0 lg:sticky lg:top-24">
      <Card
        elevated
        className="rounded-2xl border-border-strong bg-surface !p-5 text-start tabular-nums sm:!p-6"
      >
        <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
          {owned ? (
            <IconCheck size={17} className="text-success-fg" />
          ) : (
            <IconSpark size={17} className="text-primary-strong" />
          )}
          <span>
            {ownershipChecking
              ? ar
                ? 'جاري التحقق من اشتراكك…'
                : 'Checking enrollment…'
              : owned
                ? ar
                  ? 'اشتراكك نشط'
                  : 'Active subscription'
                : ar
                  ? 'تفاصيل الاشتراك'
                  : 'Enrollment details'}
          </span>
        </h2>
        {mismatch ? (
          <GradeMismatchBanner
            studentGrade={mismatch.studentGrade}
            targetGrade={mismatch.targetGrade}
            itemType="course"
            lang={lang}
            className="mt-4"
          />
        ) : null}
        {ownershipChecking ? (
          <div className="mt-4 space-y-3" aria-busy="true" role="status">
            <span className="sr-only">{t.loading}</span>
            <div className="fayq-skeleton h-10 w-32 rounded-full" />
            <div className="fayq-skeleton h-12 w-full rounded-xl" />
            <div className="fayq-skeleton h-4 w-4/5 rounded-full" />
          </div>
        ) : owned ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm leading-relaxed text-muted">
              {ar
                ? 'اشتراكك في هذه الدورة نشط الآن. يمكنك فتح قائمة الدروس ومتابعة التعلّم مباشرة.'
                : 'You have active access to this course. Open the curriculum and continue learning.'}
            </p>
            <a
              href={`#/learn/${encodeURIComponent(course.slug)}`}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
            >
              <span>{ar ? 'افتح الكورس' : 'Open course'}</span>
              <IconArrowEnd size={18} />
            </a>
          </div>
        ) : course.plans.length === 0 ? (
          <div className="mt-4 space-y-4">
            <Notice kind="info">{t.planUnavailable}</Notice>
            <a
              href={publicHref('#/courses', lang)}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
            >
              <span>{ar ? 'تصفّح الدورات المتاحة' : 'Browse available courses'}</span>
              <IconArrowEnd size={18} />
            </a>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {course.plans.length === 1 && activePlan ? (
              <PriceDisplay
                current={activePlan.currentPricePiastres}
                previous={activePlan.previousPricePiastres}
                durationDays={activePlan.durationDays}
                accessMode={activePlan.accessMode}
                accessEndsAt={activePlan.accessEndsAt}
              />
            ) : (
              <div
                role="radiogroup"
                aria-label={ar ? 'اختر خطة الاشتراك' : 'Choose an enrollment plan'}
                className="space-y-2.5"
              >
                {course.plans.map((p, idx) => {
                  const selected = activePlan?.id === p.id;
                  const priceLabel =
                    p.currentPricePiastres === 0
                      ? ar
                        ? 'مجاني'
                        : 'Free'
                      : formatEgp(p.currentPricePiastres, lang);
                  return (
                    <button
                      key={p.id}
                      ref={(el) => {
                        if (el) planRefs.current.set(p.id, el);
                        else planRefs.current.delete(p.id);
                      }}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => onSelectPlan(p.id)}
                      onKeyDown={(e) => {
                        const plans = course.plans;
                        let nextIdx: number | null = null;
                        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                          nextIdx = (idx + 1) % plans.length;
                        } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                          nextIdx = (idx - 1 + plans.length) % plans.length;
                        } else if (e.key === 'Home') {
                          nextIdx = 0;
                        } else if (e.key === 'End') {
                          nextIdx = plans.length - 1;
                        }
                        if (nextIdx === null) return;
                        e.preventDefault();
                        const nextPlan = plans[nextIdx];
                        if (!nextPlan) return;
                        onSelectPlan(nextPlan.id);
                        planRefs.current.get(nextPlan.id)?.focus();
                      }}
                      className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-start transition-colors ${
                        selected
                          ? 'border-primary-strong bg-selected'
                          : 'border-border bg-field hover:border-border-strong'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          selected ? 'border-primary-strong bg-primary' : 'border-border-strong'
                        }`}
                      >
                        {selected ? <span className="h-2 w-2 rounded-full bg-primary-ink" /> : null}
                      </span>
                      <span className="min-w-0 flex-1 space-y-1">
                        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="text-sm font-extrabold text-ink">
                            {getPlanTitle(p, ar)}
                          </span>
                          <span className="inline-flex shrink-0 items-baseline gap-2 tabular-nums">
                            {p.previousPricePiastres !== null ? (
                              <s className="text-sm font-medium text-muted">
                                {formatEgp(p.previousPricePiastres, lang)}
                              </s>
                            ) : null}
                            <span
                              className={
                                p.currentPricePiastres === 0
                                  ? 'rounded-md bg-success-bg px-2 py-0.5 text-sm font-extrabold text-success-fg'
                                  : 'text-base font-extrabold text-primary-strong'
                              }
                            >
                              {priceLabel}
                            </span>
                          </span>
                        </span>
                        <span className="block text-xs font-medium text-ink/75">
                          {getPlanSubtitle(p, ar)}
                        </span>
                        {p.accessEndsAt ? (
                          <span className="block text-xs font-semibold text-muted">
                            {t.validUntil}:{' '}
                            <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                              {displayDeadline(p.accessEndsAt, lang)} (
                              {ar ? 'بتوقيت القاهرة' : 'Cairo'})
                            </span>
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {userRole === 'ADMIN' ? (
              <Notice kind="info">
                {ar
                  ? 'الاشتراك في الكورسات متاح لحسابات الطلاب فقط.'
                  : 'Course enrollment is available to student accounts.'}
              </Notice>
            ) : activePlan ? (
              <div className="space-y-2.5">
                <a
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                  href={`#/purchase/${encodeURIComponent(activePlan.id)}`}
                >
                  <span>
                    {activePlan.currentPricePiastres === 0
                      ? ar
                        ? 'اشترك مجانًا'
                        : 'Enroll free'
                      : ar
                        ? 'اشترك الآن'
                        : 'Subscribe now'}
                  </span>
                  <IconArrowEnd size={18} />
                </a>
                {hasPreview && onJumpToPreview && !owned ? (
                  <button
                    type="button"
                    onClick={onJumpToPreview}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-field px-5 py-2 text-sm font-bold text-ink transition-colors hover:border-primary-strong hover:text-primary-strong"
                  >
                    <span>{ar ? 'معاينة الدرس الأول مجانًا' : 'Watch free preview'}</span>
                  </button>
                ) : null}
              </div>
            ) : null}
            <ul className="m-0 list-none space-y-1.5 border-t border-border p-0 pt-3 text-[13px] leading-relaxed text-ink/85">
              <li>{ar ? '• دروس مسجّلة بالكامل تذاكرها في وقتك' : '• Recorded lessons you can watch anytime'}</li>
              <li>{ar ? '• يُفتح المنهج والملفات فور تأكيد الاشتراك' : '• Full curriculum and files unlock on enrollment'}</li>
              {activePlan?.currentPricePiastres !== 0 ? (
                <li>{ar ? '• الدفع عبر المحفظة (فودافون كاش / إنستاباي)' : '• Pay via wallet (Vodafone Cash / InstaPay)'}</li>
              ) : null}
            </ul>
          </div>
        )}
      </Card>
    </aside>
  );
}
