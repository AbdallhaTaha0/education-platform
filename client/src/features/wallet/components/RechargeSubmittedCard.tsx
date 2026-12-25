import { StatusBadge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { FormActions } from '../../../components/ui/FormActions';
import { useLang } from '../../../i18n';
import { Money } from './Money';
import { readReturnPurchaseHash } from './rechargeHelpers';

interface RechargeSubmittedCardProps {
  doneId: string;
  piastres: number | null;
  go: (hash: string) => void;
}

export function RechargeSubmittedCard({
  doneId,
  piastres,
  go,
}: RechargeSubmittedCardProps): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const returnHash = readReturnPurchaseHash();

  return (
    <main id="main">
      <section className="py-8">
        <Container>
          <Card
            tone="elevated"
            elevated
            className="mx-auto max-w-[640px] rounded-2xl border-border-strong !p-6 text-start"
          >
            <StatusBadge
              text={ar ? 'قيد مراجعة الإدارة' : 'Pending admin review'}
              tone="pending"
            />
            <h1 className="mt-3 text-2xl font-extrabold text-ink">{t.rechargeSubmitted}</h1>
            <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-muted sm:text-base">
              {t.rechargeSubmittedBody}
            </p>
            <dl className="mt-4 grid gap-2.5 rounded-xl border border-border bg-surface p-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold text-muted">{ar ? 'رقم الطلب' : 'Request ID'}</dt>
                <dd className="mt-0.5 font-mono font-bold text-ink">
                  <bdi dir="ltr">#{doneId.slice(0, 8).toUpperCase()}</bdi>
                </dd>
              </div>
              {piastres !== null ? (
                <div>
                  <dt className="text-xs font-semibold text-muted">
                    {ar ? 'المبلغ المرسل' : 'Submitted amount'}
                  </dt>
                  <dd className="mt-0.5 font-extrabold tabular-nums text-primary-strong">
                    <Money piastres={piastres} />
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-xs font-semibold text-muted">
                  {ar ? 'الوقت المتوقع' : 'Expected review'}
                </dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {ar ? 'خلال ساعات العمل اليوم' : 'Same day during support hours'}
                </dd>
              </div>
            </dl>
            <FormActions>
              {returnHash ? (
                <a
                  href={returnHash}
                  data-testid="recharge-return-to-checkout"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-primary px-5 py-2.5 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                >
                  {ar ? 'العودة لإتمام الاشتراك' : 'Return to checkout'}
                </a>
              ) : null}
              <Button
                variant={returnHash ? 'secondary' : 'primary'}
                onClick={() => go('#/wallet')}
              >
                {t.backToWallet}
              </Button>
              <Button variant="secondary" onClick={() => go('#/support')}>
                {ar ? 'تواصل مع الدعم' : 'Contact support'}
              </Button>
            </FormActions>
          </Card>
        </Container>
      </section>
    </main>
  );
}
