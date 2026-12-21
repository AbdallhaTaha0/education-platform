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
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED' | 'VOIDED';
  purchaseId: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface StudentPaymobPaymentRow {
  merchantOrderId: string;
  targetType: 'COURSE_PLAN' | 'PACKAGE';
  targetId: string;
  amountPiastres: number;
  currency: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED' | 'VOIDED';
  purchaseId: string | null;
  failureReason: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  refundReason: string | null;
  createdAt: string;
}

export interface AdminPaymobPaymentRow {
  id: string;
  merchantOrderId: string;
  targetType: 'COURSE_PLAN' | 'PACKAGE';
  targetId: string;
  couponCode: string | null;
  amountPiastres: number;
  currency: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED' | 'VOIDED';
  paymobTransactionId: string | null;
  purchaseId: string | null;
  failureReason: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  refundedAmountPiastres: number | null;
  refundTransactionId: string | null;
  refundReason: string | null;
  refundedByUserId: string | null;
  createdAt: string;
  student: {
    id: string;
    displayName: string;
    email: string;
    phone: string;
  };
}

export interface AdminPaymobRefundResult {
  alreadyRefunded: boolean;
  paymentId: string;
  merchantOrderId: string;
  status: 'REFUNDED' | 'VOIDED';
  refundedAmountPiastres: number | null;
  refundTransactionId: string | null;
  refundedAt: string | null;
  revokedSubscriptionsCount: number;
  cancelledUpcomingSlotsCount: number;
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

export async function fetchMyPaymobPayments(): Promise<StudentPaymobPaymentRow[]> {
  const res = await apiFetch<{ data: { payments: StudentPaymobPaymentRow[] } }>(
    '/payments/paymob/mine',
  );
  return res.data.payments;
}

export async function fetchAdminPaymobPayments(params: {
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<{
  payments: AdminPaymobPaymentRow[];
  pagination: { page: number; pageSize: number; total: number };
}> {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  const res = await apiFetch<{
    data: {
      payments: AdminPaymobPaymentRow[];
      pagination: { page: number; pageSize: number; total: number };
    };
  }>(`/admin/payments/paymob?${qs.toString()}`);
  return res.data;
}

export async function refundAdminPaymobPayment(
  paymentId: string,
  input: { adminPassword: string; reason: string; mode?: 'REFUND' | 'VOID' },
): Promise<AdminPaymobRefundResult> {
  const res = await apiFetch<{ data: AdminPaymobRefundResult }>(
    `/admin/payments/paymob/${encodeURIComponent(paymentId)}/refund`,
    {
      method: 'POST',
      body: {
        adminPassword: input.adminPassword,
        reason: input.reason,
        ...(input.mode ? { mode: input.mode } : {}),
      },
    },
  );
  return res.data;
}
