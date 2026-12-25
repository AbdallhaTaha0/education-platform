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
}

function getPlanTitle(p: PublicPlan, ar: boolean): string {
  if (p.accessMode === 'UNTIL_REMOVAL') {
    return ar ? 'وصول مفتوح دون تاريخ انتهاء' : 'Open access (no expiry)';
  }
  if (p.durationDays !== null) {
    return ar
      ? `اشتراك لمدة ${p.durationDays} يومًا من وقت الشراء`
      : `${p.durationDays} days from enrollment`;
  }
  if (p.accessEndsAt) {
    return ar ? 'وصول حتى موعد الانتهاء المحدد' : 'Access until fixed end date';
  }
  return ar ? 'خطة اشتراك' : 'Enrollment plan';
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
                        <span className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-extrabold text-ink">
                            {getPlanTitle(p, ar)}
                          </span>
                          <span className="inline-flex items-baseline gap-2 tabular-nums">
                            {p.previousPricePiastres !== null ? (
                              <s className="text-sm font-medium text-muted">
                                {formatEgp(p.previousPricePiastres, lang)}
                              </s>
                            ) : null}
                            <span className="text-base font-extrabold text-primary-strong">
                              {priceLabel}
                            </span>
                          </span>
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
              <a
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                href={`#/purchase/${encodeURIComponent(activePlan.id)}`}
              >
                <span>{t.subscribeAction}</span>
                <IconArrowEnd size={18} />
              </a>
            ) : null}
            <p className="border-t border-border pt-3 text-sm leading-relaxed text-ink/80">
              {ar
                ? 'دروس مسجّلة بالكامل · يُفتح المنهج والملفات فور تأكيد الاشتراك · الدفع عبر المحفظة (فودافون كاش / إنستاباي).'
                : 'Recorded lessons · Full curriculum unlocks on enrollment · Pay via wallet (Vodafone Cash / InstaPay).'}
            </p>
          </div>
        )}
      </Card>
    </aside>
  );
}
