import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { FormActions } from '../../../components/ui/FormActions';
import { IconPlay } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { localizeCode, useLang } from '../../../i18n';

interface PurchaseFailedCardProps {
  errorCode: string | null;
  learnRef: string;
  go: (hash: string) => void;
}

export function PurchaseFailedCard({
  errorCode,
  learnRef,
  go,
}: PurchaseFailedCardProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const alreadyOwned = errorCode === 'COURSE_ALREADY_SUBSCRIBED';

  return (
    <main id="main">
      <section className="py-8">
        <Container>
          <Card className="mx-auto max-w-[640px] rounded-2xl !p-6 text-start">
            <h1 className="text-2xl font-extrabold text-ink">
              {alreadyOwned
                ? ar ? 'أنت مشترك في هذا الكورس بالفعل' : 'You already own this course'
                : t.purchaseTitle}
            </h1>
            <div className="mt-4">
              <Notice kind={alreadyOwned ? 'info' : 'error'}>
                {alreadyOwned
                  ? ar
                    ? 'اشتراكك في هذا الكورس نشط حاليًا ولم يُخصم أي مبلغ. يمكنك فتح الكورس ومتابعة الدروس مباشرة.'
                    : 'Your access to this course is already active and no payment was taken. Open the course to continue learning.'
                  : errorCode === 'NO_ACCESS_EXTENSION'
                    ? ar
                      ? 'اشتراكك الحالي يغطي هذا العرض بالفعل، ولم يُخصم أي مبلغ.'
                      : 'Your existing access already covers this offer. No payment was taken.'
                    : localizeCode(t, errorCode ?? 'SERVICE_ERROR')}
              </Notice>
            </div>
            <FormActions className="mt-5">
              {alreadyOwned && learnRef ? (
                <a
                  href={`#/learn/${encodeURIComponent(learnRef)}`}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-primary px-5 py-3 font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
                >
                  <IconPlay size={16} />
                  <span>{ar ? 'افتح الكورس' : 'Open course'}</span>
                </a>
              ) : null}
              <Button variant="secondary" onClick={() => go('#/courses')}>
                {t.backToCourses}
              </Button>
            </FormActions>
          </Card>
        </Container>
      </section>
    </main>
  );
}
