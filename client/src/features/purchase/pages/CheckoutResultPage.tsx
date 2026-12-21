import { useEffect, useState } from 'react';
import { ApiError, useAuth } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Card, Container } from '../../../components/ui/Card';
import { IconArrowEnd, IconCheck, IconClock, IconInfo } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { formatEgp } from '../../catalog/types/models';
import { fetchPaymobPaymentStatus, type PaymobPaymentStatusResponse } from '../api/paymob';

/**
 * Result screen returned to by Paymob Unified Checkout.
 * NEVER trusts redirect query parameters alone — always polls backend HMAC-verified status.
 */
export function CheckoutResultPage({
  query,
}: {
  query: URLSearchParams;
}): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { status: authStatus } = useAuth();
  const merchantOrderId = (query.get('merchant_order_id') ?? '').trim();

  const [payment, setPayment] = useState<PaymobPaymentStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  // CHAOS-3: automatically re-check payment status when internet reconnects.
  useEffect(() => {
    const onOnline = () => setRetryTick((n) => n + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    if (authStatus === 'loading') return;
    if (authStatus !== 'authenticated') {
      setLoading(false);
      setError(ar ? 'يرجى تسجيل الدخول لمراجعة حالة طلبك.' : 'Please sign in to view your order status.');
      return;
    }
    if (!merchantOrderId) {
      setLoading(false);
      setError(ar ? 'رقم الطلب غير موجود في الرابط.' : 'Missing order reference.');
      return;
    }

    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setError('');
    setLoading(true);

    const poll = async () => {
      try {
        const res = await fetchPaymobPaymentStatus(merchantOrderId);
        if (!active) return;
        setPayment(res);
        setError('');
        setLoading(false);
        if (res.status === 'PENDING' && attempts < 10) {
          const delay = attempts < 5 ? 2500 : 4000;
          attempts += 1;
          timer = setTimeout(() => void poll(), delay);
        }
      } catch (err) {
        if (!active) return;
        const transient = !(err instanceof ApiError) || err.status >= 500;
        if (transient && attempts < 10) {
          const delay = attempts < 5 ? 2500 : 4000;
          attempts += 1;
          timer = setTimeout(() => void poll(), delay);
          return;
        }
        setLoading(false);
        setError(
          transient
            ? ar
              ? 'تعذّر الاتصال بالخادم للتحقّق من حالة الدفع. تأكّد من الإنترنت واضغط إعادة التحقّق.'
              : 'Could not reach the server to verify payment status. Check your internet and try again.'
            : ar
              ? 'تعذّر التحقّق من حالة الدفع حاليًا.'
              : 'Unable to verify payment status right now.',
        );
      }
    };

    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [authStatus, merchantOrderId, ar, retryTick]);

  return (
    <Container>
      <main id="main" className="mx-auto max-w-2xl py-10 text-start md:py-16">
        <Card elevated className="space-y-5 rounded-2xl !p-6 sm:!p-8">
          {loading ? (
            <Loading text={ar ? 'جاري التحقّق من تأكيد الدفع…' : 'Verifying payment confirmation…'} />
          ) : error ? (
            <>
              <Notice kind="error">{error}</Notice>
              <div className="flex flex-wrap gap-3">
                {merchantOrderId && authStatus === 'authenticated' ? (
                  <Button variant="primary" onClick={() => setRetryTick((n) => n + 1)}>
                    {ar ? 'تحقّق من الحالة مجددًا' : 'Check status again'}
                  </Button>
                ) : null}
                <a
                  href="#/dashboard"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-border px-4 py-2 text-sm font-bold text-ink no-underline hover:border-primary-strong"
                >
                  <span>{ar ? 'العودة إلى حسابي' : 'Back to dashboard'}</span>
                  <IconArrowEnd size={16} />
                </a>
              </div>
            </>
          ) : payment?.status === 'PAID' && payment.failureReason === 'DUPLICATE_PAYMENT_NEEDS_REFUND' ? (
            <>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pending-bg text-pending-fg">
                  <IconInfo size={22} />
                </span>
                <div className="space-y-1">
                  <h1 className="text-2xl font-extrabold text-ink">
                    {ar ? 'لديك اشتراك نشط بالفعل — تم تسجيل دفعة مكررة للاسترجاع' : 'Already subscribed — duplicate payment flagged for refund'}
                  </h1>
                  <p className="text-sm text-muted">
                    {ar
                      ? `رقم الطلب: ${payment.merchantOrderId}. اشتراكك الأول نشط بالفعل، وقد تم تعليم هذه العملية المكررة للمراجعة والاسترجاع الكامل من الإدارة.`
                      : `Order: ${payment.merchantOrderId}. Your original subscription is already active, and this duplicate payment has been flagged for full refund by our team.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <a
                  href="#/dashboard"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline hover:bg-primary-hover"
                >
                  <span>{ar ? 'افتح لوحة الطالب' : 'Open dashboard'}</span>
                  <IconArrowEnd size={16} />
                </a>
                <a
                  href="#/purchases"
                  className="inline-flex min-h-[44px] items-center rounded-control border border-border px-4 py-2 text-sm font-bold text-ink no-underline hover:border-primary-strong"
                >
                  {ar ? 'سجل المشتريات' : 'Purchase history'}
                </a>
              </div>
            </>
          ) : payment?.status === 'PAID' ? (
            <>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
                  <IconCheck size={22} />
                </span>
                <div className="space-y-1">
                  <h1 className="text-2xl font-extrabold text-ink">
                    {ar ? 'تم الدفع وتفعيل الاشتراك بنجاح!' : 'Payment confirmed!'}
                  </h1>
                  <p className="text-sm text-muted">
                    {ar
                      ? `المبلغ المدفوع: ${formatEgp(payment.amountPiastres, 'ar')} · رقم الطلب: ${payment.merchantOrderId}`
                      : `Paid: ${formatEgp(payment.amountPiastres, 'en')} · Order: ${payment.merchantOrderId}`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <a
                  href="#/dashboard"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline hover:bg-primary-hover"
                >
                  <span>{ar ? 'افتح لوحة الطالب' : 'Open dashboard'}</span>
                  <IconArrowEnd size={16} />
                </a>
                <a
                  href="#/purchases"
                  className="inline-flex min-h-[44px] items-center rounded-control border border-border px-4 py-2 text-sm font-bold text-ink no-underline hover:border-primary-strong"
                >
                  {ar ? 'سجل المشتريات' : 'Purchase history'}
                </a>
              </div>
            </>
          ) : payment?.status === 'REFUNDED' || payment?.status === 'VOIDED' ? (
            <>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pending-bg text-pending-fg">
                  <IconInfo size={22} />
                </span>
                <div className="space-y-1">
                  <h1 className="text-2xl font-extrabold text-ink">
                    {ar
                      ? payment.status === 'VOIDED'
                        ? 'تم إلغاء عملية الدفع (Void)'
                        : 'تم استرجاع مبلغ هذا الطلب'
                      : payment.status === 'VOIDED'
                        ? 'Payment was voided'
                        : 'This payment was refunded'}
                  </h1>
                  <p className="text-sm text-muted">
                    {ar
                      ? `رقم الطلب: ${payment.merchantOrderId}. تم إلغاء الاشتراك المرتبط بهذا الطلب، وسيصل المبلغ إلى وسيلة الدفع الأصلية خلال 7–14 يوم عمل (حسب البنك).`
                      : `Order: ${payment.merchantOrderId}. Linked access has been revoked, and funds return to the original payment method within 7–14 business days depending on your bank.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <a
                  href="#/purchases"
                  className="inline-flex min-h-[44px] items-center rounded-control border border-border px-4 py-2 text-sm font-bold text-ink no-underline hover:border-primary-strong"
                >
                  {ar ? 'سجل المشتريات' : 'Purchase history'}
                </a>
                <a
                  href="#/courses"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline hover:bg-primary-hover"
                >
                  <span>{ar ? 'تصفّح الدورات والباقات' : 'Browse courses & packages'}</span>
                  <IconArrowEnd size={16} />
                </a>
              </div>
            </>
          ) : payment?.status === 'FAILED' ? (
            <>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-500">
                  <IconInfo size={22} />
                </span>
                <div className="space-y-1">
                  <h1 className="text-2xl font-extrabold text-ink">
                    {ar ? 'لم تكتمل عملية الدفع' : 'Payment was not completed'}
                  </h1>
                  <p className="text-sm text-muted">
                    {ar
                      ? 'لم يتم خصم أي مبلغ أو تأكيد الاشتراك. يمكنك المحاولة مرة أخرى أو اختيار وسيلة دفع أخرى.'
                      : 'No subscription was activated. You can retry checkout or choose another payment method.'}
                  </p>
                </div>
              </div>
              <a
                href={`#/checkout?type=${payment.targetType === 'PACKAGE' ? 'package' : 'course'}&id=${encodeURIComponent(payment.targetId)}`}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline hover:bg-primary-hover"
              >
                <span>{ar ? 'إعادة المحاولة' : 'Try again'}</span>
                <IconArrowEnd size={16} />
              </a>
            </>
          ) : (
            <>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pending-bg text-pending-fg">
                  <IconClock size={22} />
                </span>
                <div className="space-y-1">
                  <h1 className="text-2xl font-extrabold text-ink">
                    {ar ? 'جاري انتظار تأكيد بوابة الدفع' : 'Waiting for payment confirmation'}
                  </h1>
                  <p className="text-sm text-muted">
                    {ar
                      ? `رقم الطلب: ${merchantOrderId}. سيتم تفعيل الاشتراك تلقائيًا فور وصول إشعار Paymob.`
                      : `Order: ${merchantOrderId}. Your access activates automatically as soon as Paymob confirms the transaction.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button variant="primary" onClick={() => setRetryTick((n) => n + 1)}>
                  {ar ? 'تحقّق من الحالة مجددًا' : 'Check status again'}
                </Button>
                <a
                  href="#/dashboard"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-border px-4 py-2 text-sm font-bold text-ink no-underline hover:border-primary-strong"
                >
                  <span>{ar ? 'العودة إلى لوحة الطالب' : 'Back to dashboard'}</span>
                </a>
              </div>
            </>
          )}
        </Card>
      </main>
    </Container>
  );
}
