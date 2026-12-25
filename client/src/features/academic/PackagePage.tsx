import { Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { IconArrowStart } from '../../components/ui/Icons';
import { Loading, Notice } from '../../components/ui/Notice';
import { publicHref } from '../../seo/paths';
import { GradeMismatchConfirmDialog } from '../purchase/components/GradeMismatchConfirmDialog';
import { gradeMismatchInfo, resolvePublicSlots } from './model';
import { PackageCheckoutSidebar } from './package-page/PackageCheckoutSidebar';
import { PackageDetailsCard } from './package-page/PackageDetailsCard';
import { PackageReceiptCard } from './package-page/PackageReceiptCard';
import { usePackageCheckout } from './package-page/usePackageCheckout';

export function PackagePage({ id }: { id: string }): JSX.Element {
  const c = usePackageCheckout(id);
  const { lang, ar, t, user, pkg, receipt, error, message, loading, busy } = c;
  const slots = pkg ? resolvePublicSlots(pkg) : [];
  const studentSchoolYear = user?.role === 'STUDENT' ? (user.schoolYear ?? null) : null;
  const mismatch = gradeMismatchInfo(studentSchoolYear, pkg?.grade);
  const effectiveMismatch = c.serverMismatch ?? mismatch;
  const ownedSlotCourseIds = new Set(c.review?.existingAccess?.courseIds ?? []);
  const isPresale = pkg !== null && (pkg.presale === true || slots.some((s) => s.state === 'COMING_SOON'));
  const scopeMetaLine = pkg
    ? [
        pkg.subject ? (ar ? pkg.subject.nameAr : pkg.subject.nameEn) : null,
        pkg.teacher ? (ar ? pkg.teacher.nameAr : pkg.teacher.nameEn) : null,
      ]
        .filter(Boolean)
        .join(' - ')
    : '';

  return (
    <main id="main">
      <Container>
        <section className="py-7 md:py-10">
          <nav
            aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'}
            className="mb-5 flex flex-wrap items-center gap-2 text-sm text-muted"
          >
            <a
              href={publicHref('#/courses', lang)}
              className="footer-discovery inline-flex items-center gap-1.5 hover:text-primary-strong"
            >
              <IconArrowStart size={16} />
              <span>{t.navCourses}</span>
            </a>
            {pkg ? (
              <span aria-current="page" className="font-semibold text-ink">
                / {ar ? pkg.titleAr : pkg.titleEn}
              </span>
            ) : null}
          </nav>

          {loading ? <Loading text={t.loading} /> : null}
          {error && error !== 'ALREADY_SUBSCRIBED' ? (
            <div className="mb-4 space-y-3">
              <Notice kind="error">{message}</Notice>
              {error === 'OFFER_CHANGED' ? (
                <Button variant="secondary" onClick={() => void c.load()}>
                  {t.retryLabel}
                </Button>
              ) : null}
            </div>
          ) : null}

          {receipt ? (
            <PackageReceiptCard
              receipt={receipt}
              lang={lang}
              priceLabel={t.priceLabel}
              validUntil={t.validUntil}
            />
          ) : !loading && pkg ? (
            <div className="grid items-start gap-7 lg:grid-cols-[1.35fr_0.85fr] lg:gap-8">
              <PackageDetailsCard
                pkg={pkg}
                slots={slots}
                savingsPiastres={c.savingsPiastres}
                isPresale={isPresale}
                studentSchoolYear={studentSchoolYear}
                ownedSlotCourseIds={ownedSlotCourseIds}
                scopeMetaLine={scopeMetaLine}
                hasReviewWarnings={Boolean(c.review?.warnings.length)}
              />
              <PackageCheckoutSidebar
                pkg={pkg}
                slotsCount={slots.length}
                savingsPiastres={c.savingsPiastres}
                isPresale={isPresale}
                effectiveMismatch={effectiveMismatch}
                error={error}
                status={c.status}
                userRole={user?.role}
                balance={c.balance}
                reviewReady={Boolean(c.review)}
                busy={busy}
                couponInput={c.couponInput}
                setCouponInput={c.setCouponInput}
                couponBusy={c.couponBusy}
                couponError={c.couponError}
                appliedCoupon={c.appliedCoupon}
                onRemoveCoupon={() => {
                  c.setAppliedCoupon(null);
                  c.setCouponError('');
                }}
                onApplyCoupon={c.applyCoupon}
                onPurchaseClick={() => {
                  if (effectiveMismatch) c.setMismatchOpen(true);
                  else void c.buy(false);
                }}
              />
            </div>
          ) : null}
        </section>
      </Container>
      {pkg && effectiveMismatch ? (
        <GradeMismatchConfirmDialog
          open={c.mismatchOpen}
          itemType="package"
          itemTitle={ar ? pkg.titleAr : pkg.titleEn}
          studentGrade={effectiveMismatch.studentGrade}
          targetGrade={effectiveMismatch.targetGrade}
          pricePiastres={c.appliedCoupon ? c.appliedCoupon.finalPricePiastres : pkg.pricePiastres}
          lang={lang}
          busy={busy}
          onCancel={() => c.setMismatchOpen(false)}
          onConfirm={() => void c.buy(true)}
        />
      ) : null}
    </main>
  );
}
