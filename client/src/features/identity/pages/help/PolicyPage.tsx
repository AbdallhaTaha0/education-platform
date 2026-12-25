import { publicHref } from '../../../../seo/paths';
import { useAuth } from '../../../../auth';
import { useLang } from '../../../../i18n';
import { Card, Container } from '../../../../components/ui/Card';
import { IconArrowEnd, IconArrowStart, IconInfo } from '../../../../components/ui/Icons';
import { Notice } from '../../../../components/ui/Notice';
import { policyDrafts, publishedPolicy } from './policyContent';

export function PolicyPage({ kind, review = false }: { kind: string; review?: boolean }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { user } = useAuth();
  const policyMeta = policyDrafts.find((p) => p.key === kind);
  const siblings = policyDrafts.filter((p) => p.key !== kind);
  const published = !review ? publishedPolicy(kind, ar) : null;

  const scopedHeading =
    kind === 'terms'
      ? ar
        ? 'شروط الاستخدام غير معتمدة بعد'
        : 'Terms of use not yet finalized'
      : kind === 'privacy'
        ? ar
          ? 'سياسة الخصوصية غير معتمدة بعد'
          : 'Privacy policy not yet finalized'
        : ar
          ? 'سياسة الاسترداد غير معتمدة بعد'
          : 'Refund policy not yet finalized';

  const scopedBody =
    kind === 'terms'
      ? ar
        ? 'لم يعتمد المالك شروط الاستخدام النهائية بعد، وليست أي بنود هنا نافذة حاليًا. سيظهر النص المعتمد هنا فور مراجعة المالك واعتماده.'
        : 'The owner has not yet adopted the final terms of use, and no terms on this page are in effect yet. Approved text will appear here once finalized.'
      : kind === 'privacy'
        ? ar
          ? 'لم يعتمد المالك سياسة الخصوصية النهائية بعد، وليست أي بنود هنا نافذة حاليًا. ستظهر السياسة المعتمدة هنا فور مراجعة المالك واعتمادها.'
          : 'The owner has not yet adopted the final privacy policy, and no privacy terms on this page are in effect yet. The approved policy will appear here once finalized.'
        : ar
          ? 'لم يعتمد المالك سياسة الاسترداد بعد، ولا تُنشئ هذه الصفحة أي حق أو مهلة للاسترداد. للاستفسار عن عملية دفع محددة، تواصل مع فريق الدعم مع إرفاق تفاصيل الطلب.'
          : 'The owner has not yet adopted a refund policy, and this page does not establish refund entitlements. For questions about a specific payment, contact Help and support with your order details.';

  return (
    <Container>
      <main
        id="main"
        className={
          review
            ? 'max-w-[68ch] space-y-5 py-10 text-start'
            : 'mx-auto flex max-w-[720px] flex-col justify-center space-y-6 py-10 text-start md:min-h-[58vh] md:py-14'
        }
      >
        <h1 className="page-title text-ink">
          {review
            ? ar
              ? 'مراجعة مسودات السياسات'
              : 'Policy draft review'
            : published?.title ?? policyMeta?.[ar ? 'ar' : 'en'] ?? (ar ? 'السياسات' : 'Policies')}
        </h1>
        {review && user?.role !== 'ADMIN' ? (
          <Notice kind="error" inline>
            <p>
              {ar
                ? 'للإدارة فقط. هذه الصفحة متاحة لحسابات الإدارة فقط.'
                : 'ADMIN only. This page is available to ADMIN accounts only.'}
            </p>
            <a
              href="#/dashboard"
              className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 font-bold underline underline-offset-4"
            >
              <IconArrowStart size={16} />
              <span>{ar ? 'العودة إلى حسابي' : 'Back to my account'}</span>
            </a>
          </Notice>
        ) : review ? (
          <>
            <Notice kind="pending" icon={<IconInfo size={14} />}>
              {ar
                ? 'لم يعتمد المالك السياسات بعد. هذه الصفحات ليست شروطًا نافذة ولا سياسة استرداد معتمدة.'
                : 'The owner has not adopted the policies yet. These pages are not effective terms or an approved refund policy.'}
            </Notice>
            {policyDrafts.map((p) => {
              const body = ar ? p.bodyAr : p.bodyEn;
              const marker = ar ? 'ما زال مطلوبًا من المالك' : 'Owner input required';
              const splitAt = body.indexOf(marker);
              const intro = splitAt >= 0 ? body.slice(0, splitAt).trim() : body;
              const ownerRaw =
                splitAt >= 0 ? body.slice(splitAt + marker.length).trim().replace(/^:/, '').trim() : '';
              const ownerItems =
                !ar && ownerRaw ? ownerRaw.charAt(0).toUpperCase() + ownerRaw.slice(1) : ownerRaw;
              const ownerList = ownerItems
                ? ownerItems
                    .replace(/\.$/, '')
                    .split(/،\s*|,\s+/)
                    .map((item) => item.trim())
                    .filter(Boolean)
                : [];
              return (
                <Card key={p.key} className="rounded-2xl !p-5 sm:!p-6">
                  <h2 className="text-xl font-bold text-ink">
                    {ar ? p.ar : p.en} — {ar ? 'مسودة للمراجعة' : 'Draft for review'}
                  </h2>
                  <p className="mt-3 max-w-[68ch] text-sm leading-relaxed text-muted sm:text-base">
                    {intro}
                  </p>
                  {ownerItems ? (
                    <div className="mt-4 rounded-control border border-border bg-field px-4 py-3">
                      <h3 className="text-sm font-bold text-ink">{marker}</h3>
                      {ownerList.length > 1 ? (
                        <ul className="mt-1.5 list-disc space-y-1 ps-5 text-sm leading-relaxed text-muted sm:text-base">
                          {ownerList.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1.5 text-sm leading-relaxed text-muted sm:text-base">{ownerItems}</p>
                      )}
                    </div>
                  ) : null}
                </Card>
              );
            })}
            <a
              href={publicHref('#/support', lang)}
              className="inline-flex min-h-[44px] items-center gap-1.5 font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
            >
              <span>{ar ? 'المساعدة والدعم' : 'Help and support'}</span>
              <IconArrowEnd size={16} />
            </a>
          </>
        ) : published ? (
          <Card elevated className="space-y-6 rounded-2xl !p-6 sm:!p-8">
            <div className="space-y-2 border-b border-border pb-4">
              <p className="text-xs font-semibold text-muted">
                {ar ? `آخر تحديث: ${published.updated}` : `Last updated: ${published.updated}`}
              </p>
              <p className="text-sm leading-relaxed text-ink/90 sm:text-base">{published.intro}</p>
            </div>
            <div className="space-y-5">
              {published.sections.map((section) => (
                <section key={section.heading} className="space-y-2">
                  <h2 className="text-base font-extrabold text-ink sm:text-lg">{section.heading}</h2>
                  <ul className="list-disc space-y-1.5 ps-5 text-sm leading-relaxed text-muted sm:text-base">
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
              <a
                href={publicHref('#/support', lang)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover"
              >
                <span>{ar ? 'المساعدة والدعم' : 'Help and support'}</span>
                <IconArrowEnd size={16} />
              </a>
              <div className="flex flex-wrap items-center gap-4 text-sm">
                {siblings.map((s) => (
                  <a
                    key={s.key}
                    href={publicHref(`#/${s.key}`, lang)}
                    className="inline-flex min-h-[44px] items-center font-bold text-muted underline underline-offset-4 transition-colors hover:text-primary-strong"
                  >
                    {ar ? s.ar : s.en}
                  </a>
                ))}
              </div>
            </div>
          </Card>
        ) : (
          <Card elevated className="space-y-5 rounded-2xl border-pending-fg/35 !p-6 sm:!p-7">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-pending-fg/40 bg-pending-bg text-pending-fg">
                <IconInfo size={18} />
              </span>
              <div className="space-y-2">
                <h2 className="text-lg font-extrabold text-pending-fg">{scopedHeading}</h2>
                <p className="text-base leading-relaxed text-ink/90">{scopedBody}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
              <a
                href={publicHref('#/support', lang)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover"
              >
                <span>{ar ? 'المساعدة والدعم' : 'Help and support'}</span>
                <IconArrowEnd size={16} />
              </a>
              <div className="flex flex-wrap items-center gap-4 text-sm">
                {siblings.map((s) => (
                  <a
                    key={s.key}
                    href={publicHref(`#/${s.key}`, lang)}
                    className="inline-flex min-h-[44px] items-center font-bold text-muted underline underline-offset-4 transition-colors hover:text-primary-strong"
                  >
                    {ar ? s.ar : s.en}
                  </a>
                ))}
              </div>
            </div>
          </Card>
        )}
      </main>
    </Container>
  );
}
