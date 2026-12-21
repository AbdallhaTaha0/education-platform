import { apiFetch } from '../../../auth';
import { newIdempotencyKey } from '../../../utils';
import type { PurchaseHistoryRow, PurchaseReceipt, SubscriptionView } from '../types/models';

export { newIdempotencyKey };

export async function purchaseCourse(
  planId: string,
  idempotencyKey: string,
  couponCode?: string,
  confirmGradeMismatch?: boolean,
): Promise<PurchaseReceipt> {
  const body = await apiFetch<{ data: PurchaseReceipt }>('/wallet/purchases', {
    method: 'POST',
    retryOnAuth: false,
    body: {
      planId,
      idempotencyKey,
      ...(couponCode ? { couponCode } : {}),
      ...(confirmGradeMismatch ? { confirmGradeMismatch: true } : {}),
    },
  });
  return body.data;
}

export async function fetchMyPurchases(): Promise<PurchaseHistoryRow[]> {
  const body = await apiFetch<{ data: { purchases: PurchaseHistoryRow[] } }>('/wallet/purchases', {
    retryOnAuth: true,
  });
  return body.data.purchases;
}

export async function fetchPurchasePage(page: number, pageSize: number) {
  return (await apiFetch<{ data: { purchases: PurchaseHistoryRow[]; pagination: import('../../../components/ui/Pagination').PageInfo } }>(`/wallet/purchases?page=${page}&pageSize=${pageSize}`, { retryOnAuth: true })).data;
}

export async function fetchMySubscriptions(): Promise<SubscriptionView[]> {
  const body = await apiFetch<{ data: { subscriptions: SubscriptionView[] } }>(
    '/wallet/subscriptions',
    { retryOnAuth: true },
  );
  return body.data.subscriptions;
}
