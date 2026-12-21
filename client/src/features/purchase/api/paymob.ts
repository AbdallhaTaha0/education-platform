import { apiFetch } from '../../../auth';

export interface PaymobPublicConfig {
  enabled: boolean;
  methods: Array<'CARD' | 'WALLET'>;
}

export interface PaymobIntentionResponse {
  paymentId: string;
  merchantOrderId: string;
  amountPiastres: number;
  currency: 'EGP';
  checkoutUrl: string;
}

export interface PaymobPaymentStatusResponse {
  merchantOrderId: string;
  targetType: 'COURSE_PLAN' | 'PACKAGE';
  targetId: string;
  amountPiastres: number;
  currency: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
  purchaseId: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

export async function fetchPaymobConfig(): Promise<PaymobPublicConfig> {
  const res = await apiFetch<{ data: PaymobPublicConfig }>('/payments/paymob/config', {
    retryOnAuth: false,
  });
  return res.data;
}

export async function createPaymobCheckout(input: {
  targetType: 'COURSE_PLAN' | 'PACKAGE';
  targetId: string;
  couponCode?: string;
  confirmGradeMismatch?: boolean;
}): Promise<PaymobIntentionResponse> {
  const res = await apiFetch<{ data: PaymobIntentionResponse }>('/payments/paymob/intention', {
    method: 'POST',
    body: {
      targetType: input.targetType,
      targetId: input.targetId,
      ...(input.couponCode ? { couponCode: input.couponCode } : {}),
      ...(input.confirmGradeMismatch ? { confirmGradeMismatch: true } : {}),
    },
  });
  return res.data;
}

export async function fetchPaymobPaymentStatus(
  merchantOrderId: string,
): Promise<PaymobPaymentStatusResponse> {
  const res = await apiFetch<{ data: PaymobPaymentStatusResponse }>(
    `/payments/paymob/status/${encodeURIComponent(merchantOrderId)}`,
  );
  return res.data;
}
