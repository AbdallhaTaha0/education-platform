import { StatusBadge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { FormActions } from '../../../components/ui/FormActions';
import { IconPlay } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import { displayDeadline, type AccessMode } from '../../academic/model';
import { Money } from '../../wallet/components/Money';
import type { PurchaseReceipt } from '../types/models';
import { PurchaseSnapshotBadges } from './PurchaseSnapshotBadges';

interface PurchaseReceiptCardProps {
  receipt: PurchaseReceipt;
  courseTitle: string;
  courseSlug: string | undefined;
  grade: string | null | undefined;
  term: number | null | undefined;
  subjectName: string | null;
  teacherName: string | null;
  fallbackMode: AccessMode;
  go: (hash: string) => void;
}

export function PurchaseReceiptCard({
  receipt,
  courseTitle,
  courseSlug,
  grade,
  term,
  subjectName,
  teacherName,
  fallbackMode,
  go,
}: PurchaseReceiptCardProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const receiptSubject = (ar ? receipt.subjectNameAr : receipt.subjectNameEn) ?? subjectName;
  const receiptTeacher = (ar ? receipt.teacherNameAr : receipt.teacherNameEn) ?? teacherName;

  return (
    <main id="main">
      <section className="py-8">
        <Container>
          <Card
            tone="elevated"
            elevated
            className="mx-auto max-w-[640px] rounded-2xl border-border-strong !p-6 text-start tabular-nums"
          >
            <StatusBadge
              text={ar ? 'تم الاشتراك بنجاح' : 'Enrollment confirmed'}
              tone="success"
            />
            <h1 className="mt-3 text-2xl font-extrabold text-ink">{t.purchaseReceipt}</h1>
            <p className="mt-1.5 text-lg font-extrabold text-ink">{courseTitle}</p>
            <PurchaseSnapshotBadges
              grade={grade}
              term={term}
              subjectName={receiptSubject}
              teacherName={receiptTeacher}
              accessMode={receipt.accessMode ?? fallbackMode}
              durationDays={receipt.durationDays}
              ar={ar}
              lang={lang}
            />
            <dl className="mt-5 divide-y divide-border/70 rounded-control border border-border bg-field px-4">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <dt className="shrink-0 text-sm text-muted">{t.priceLabel}</dt>
                <dd className="text-lg font-extrabold text-primary-strong">
                  {receipt.pricePiastres === 0 ? (
                    ar ? 'مجاني' : 'Free'
                  ) : (
                    <Money piastres={receipt.pricePiastres} />
                  )}
                </dd>
              </div>
              {receipt.durationDays !== null ? (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <dt className="shrink-0 text-sm text-muted">{t.durationLabel}</dt>
                  <dd className="font-bold text-ink">
                    {receipt.durationDays} {t.daysUnit}
                  </dd>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <dt className="shrink-0 text-sm text-muted">
                  {ar ? 'الاشتراك سارٍ حتى' : t.validUntil}
                </dt>
                <dd className="text-end font-bold text-ink">
                  {receipt.subscription.expiresAt
                    ? `${displayDeadline(receipt.subscription.expiresAt, lang)} (${ar ? 'القاهرة' : 'Cairo'})`
                    : ar
                      ? 'بدون تاريخ انتهاء، حتى الحذف النهائي للكورس'
                      : 'No expiry, until permanent course removal'}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <dt className="shrink-0 text-sm text-muted">
                  {ar ? 'رقم الإيصال' : 'Receipt reference'}
                </dt>
                <dd className="break-all font-mono text-xs font-semibold text-muted" dir="ltr">
                  {receipt.id}
                </dd>
              </div>
            </dl>
            <FormActions>
              <Button onClick={() => go(`#/learn/${encodeURIComponent(courseSlug || receipt.courseId)}`)}>
                <IconPlay size={16} />
                <span>{ar ? 'افتح الكورس' : 'Open course'}</span>
              </Button>
              <Button variant="secondary" onClick={() => go('#/courses')}>
                {t.backToCourses}
              </Button>
              <Button variant="secondary" onClick={() => go('#/wallet')}>
                {t.backToWallet}
              </Button>
            </FormActions>
          </Card>
        </Container>
      </section>
    </main>
  );
}
