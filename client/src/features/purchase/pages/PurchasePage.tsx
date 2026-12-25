import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { publicHref } from '../../../seo/paths';
import { IconReceipt } from '../../../components/ui/Icons';
import { Notice, EmptyState } from '../../../components/ui/Notice';
import { PurchaseSkeleton } from '../../../components/ui/Skeletons';
import { gradeMismatchInfo } from '../../academic/model';
import { GradeMismatchBanner } from '../../academic/GradeBadge';
import { GradeMismatchConfirmDialog } from '../components/GradeMismatchConfirmDialog';
import { PurchaseSnapshotBadges } from '../components/PurchaseSnapshotBadges';
import { PurchaseReceiptCard } from '../components/PurchaseReceiptCard';
import { PurchaseFailedCard } from '../components/PurchaseFailedCard';
import { PurchaseSummaryList } from '../components/PurchaseSummaryList';
import { PurchaseCouponBox } from '../components/PurchaseCouponBox';
import { PurchaseInsufficientFunds } from '../components/PurchaseInsufficientFunds';
import { usePurchaseFlow } from '../hooks/usePurchaseFlow';

export function PurchasePage({
  planId,
  go,
}: {
  planId: string;
  go: (hash: string) => void;
}): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const flow = usePurchaseFlow(planId, go);
  const courseTitle = flow.courseMeta ? (ar ? flow.courseMeta.titleAr : flow.courseMeta.titleEn) : '';
  const subjectName = flow.courseMeta ? (ar ? flow.courseMeta.subjectAr : flow.courseMeta.subjectEn) : null;
  const teacherName = flow.courseMeta ? (ar ? flow.courseMeta.teacherAr : flow.courseMeta.teacherEn) : null;

  if (flow.status !== 'authenticated' || flow.phase === 'loading') {
    return (
      <main id="main">
        <section className="py-8">
          <Container><PurchaseSkeleton label={t.loading} /></Container>
        </section>
      </main>
    );
  }

  if (flow.phase === 'receipt' && flow.receipt !== null) {
    return (
      <PurchaseReceiptCard
        receipt={flow.receipt}
        courseTitle={courseTitle}
        courseSlug={flow.courseMeta?.slug}
        grade={flow.courseMeta?.grade}
        term={flow.courseMeta?.term}
        subjectName={subjectName}
        teacherName={teacherName}
        fallbackMode={flow.mode}
        go={go}
      />
    );
  }

  if (flow.phase === 'failed') {
    return (
      <PurchaseFailedCard
        errorCode={flow.errorCode}
        learnRef={flow.courseMeta?.slug || flow.courseId}
        go={go}
      />
    );
  }

  if (flow.price === null) {
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <h1 className="text-2xl font-extrabold text-ink">{t.purchaseTitle}</h1>
            <div className="mt-4">
              <EmptyState
                text={t.planUnavailable}
                action={
                  <Button variant="secondary" onClick={() => go('#/courses')}>
                    {t.backToCourses}
                  </Button>
                }
              />
            </div>
          </Container>
        </section>
      </main>
    );
  }

  const finalPrice = flow.effectivePrice ?? flow.price;
  const effectiveMismatch =
    flow.serverMismatch ?? gradeMismatchInfo(flow.studentSchoolYear, flow.courseMeta?.grade);
  const short = flow.balance !== null && flow.balance < finalPrice;
  const needsRecharge = short || flow.errorCode === 'INSUFFICIENT_FUNDS';
  const shortfall = short && flow.balance !== null ? finalPrice - flow.balance : null;
  const pendingTotal = flow.pendingRecharges.reduce((sum, r) => sum + r.amountPiastres, 0);
  const pendingCoversShortfall =
    flow.pendingRecharges.length > 0 && shortfall !== null && pendingTotal >= shortfall;

  return (
    <main id="main">
      <section className="py-4 sm:py-8">
        <Container>
          <nav
            aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'}
            className="mx-auto mb-4 max-w-2xl text-sm text-muted"
          >
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <a href={publicHref('#/', lang)} className="inline-flex min-h-[44px] items-center font-semibold hover:text-primary-strong">
                  {t.navHome}
                </a>
              </li>
              <li aria-hidden="true" className="text-border-strong">/</li>
              <li>
                <a href={publicHref('#/courses', lang)} className="inline-flex min-h-[44px] items-center font-semibold hover:text-primary-strong">
                  {t.navCourses}
                </a>
              </li>
              {flow.courseMeta ? (
                <>
                  <li aria-hidden="true" className="text-border-strong">/</li>
                  <li>
                    <a
                      href={publicHref(`#/courses/${encodeURIComponent(flow.courseMeta.slug)}`, lang)}
                      className="inline-flex min-h-[44px] max-w-[16rem] items-center truncate font-semibold hover:text-primary-strong"
                    >
                      {courseTitle}
                    </a>
                  </li>
                </>
              ) : null}
              <li aria-hidden="true" className="text-border-strong">/</li>
              <li aria-current="page" className="font-bold text-ink">{t.purchaseTitle}</li>
            </ol>
          </nav>

          <Card
            tone="elevated"
            elevated
            className="mx-auto max-w-2xl rounded-2xl border-primary/35 !p-4 text-start tabular-nums sm:!p-7"
          >
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-primary/30 bg-primary/15 text-primary-strong sm:h-9 sm:w-9">
                <IconReceipt size={18} />
              </span>
              <h1 className="text-xl font-extrabold text-ink sm:text-2xl">{t.purchaseTitle}</h1>
            </div>
            <p className="mt-2 text-base font-extrabold text-ink sm:mt-3 sm:text-lg">{courseTitle}</p>
            <PurchaseSnapshotBadges
              grade={flow.courseMeta?.grade}
              term={flow.courseMeta?.term}
              studentSchoolYear={flow.studentSchoolYear}
              subjectName={subjectName}
              teacherName={teacherName}
              accessMode={flow.mode}
              durationDays={flow.duration}
              ar={ar}
              lang={lang}
            />
            {effectiveMismatch ? (
              <GradeMismatchBanner
                studentGrade={effectiveMismatch.studentGrade}
                targetGrade={effectiveMismatch.targetGrade}
                itemType="course"
                lang={lang}
                onBrowseOwnGrade={() =>
                  go(`#/courses?grade=${encodeURIComponent(effectiveMismatch.studentGrade)}`)
                }
                className="mt-4"
              />
            ) : null}
            <PurchaseSummaryList
              grade={flow.courseMeta?.grade}
              mismatchStudentGrade={effectiveMismatch?.studentGrade ?? null}
              price={flow.price}
              finalPrice={finalPrice}
              appliedCoupon={flow.appliedCoupon}
              mode={flow.mode}
              duration={flow.duration}
              deadline={flow.deadline}
              balance={flow.balance}
              short={short}
            />
            {flow.price > 0 ? (
              <PurchaseCouponBox
                couponInput={flow.couponInput}
                appliedCoupon={flow.appliedCoupon}
                couponError={flow.couponError}
                couponBusy={flow.couponBusy}
                ar={ar}
                onInputChange={flow.setCouponInput}
                onApply={() => void flow.applyCoupon()}
                onRemove={() => { flow.setAppliedCoupon(null); flow.setCouponError(''); }}
              />
            ) : null}
            {needsRecharge ? (
              <PurchaseInsufficientFunds
                pendingCount={flow.pendingRecharges.length}
                pendingTotal={pendingTotal}
                shortfall={shortfall}
                pendingCoversShortfall={pendingCoversShortfall}
                go={go}
              />
            ) : null}
            {flow.errorCode !== null && flow.errorCode !== 'INSUFFICIENT_FUNDS' ? (
              <div className="mt-4"><Notice kind="error">{localizeCode(t, flow.errorCode)}</Notice></div>
            ) : null}
            {!needsRecharge ? (
              <FormActions className="mt-4">
                <Button
                  data-testid="purchase-confirm-btn"
                  onClick={() => {
                    if (effectiveMismatch) flow.setMismatchOpen(true);
                    else void flow.confirm(false);
                  }}
                  disabled={flow.phase === 'confirming'}
                >
                  {flow.phase === 'confirming'
                    ? t.confirming
                    : flow.price === 0
                      ? ar ? 'اشترك مجانًا' : 'Enroll for free'
                      : t.confirmPurchase}
                </Button>
                <Button variant="secondary" onClick={() => go('#/courses')}>{t.cancel}</Button>
              </FormActions>
            ) : null}
          </Card>
        </Container>
      </section>
      {effectiveMismatch ? (
        <GradeMismatchConfirmDialog
          open={flow.mismatchOpen}
          itemType="course"
          itemTitle={courseTitle}
          studentGrade={effectiveMismatch.studentGrade}
          targetGrade={effectiveMismatch.targetGrade}
          pricePiastres={finalPrice}
          lang={lang}
          busy={flow.phase === 'confirming'}
          onCancel={() => flow.setMismatchOpen(false)}
          onBrowseOwnGrade={() => {
            flow.setMismatchOpen(false);
            go(`#/courses?grade=${encodeURIComponent(effectiveMismatch.studentGrade)}`);
          }}
          onConfirm={() => void flow.confirm(true)}
        />
      ) : null}
    </main>
  );
}
