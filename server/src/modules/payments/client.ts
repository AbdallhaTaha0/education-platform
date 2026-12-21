import { ApiError } from '../identity/errors.js';
import type { PaymobConfig } from './config.js';

export interface PaymobIntentionRequest {
  amountPiastres: number;
  currency: 'EGP';
  merchantOrderId: string;
  itemName: string;
  itemDescription: string;
  customer: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
  };
  redirectionUrl: string;
  notificationUrl: string;
}

export interface PaymobIntentionResult {
  intentionId: string;
  clientSecret: string;
  checkoutUrl: string;
}

export type PaymobFetch = (url: string, init: RequestInit) => Promise<Response>;

const PAYMOB_FETCH_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(
  fetchFn: PaymobFetch,
  url: string,
  init: RequestInit,
  timeoutMs = PAYMOB_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function createPaymobIntention(
  cfg: PaymobConfig,
  input: PaymobIntentionRequest,
  fetchFn: PaymobFetch = fetch,
): Promise<PaymobIntentionResult> {
  const payload = {
    amount: input.amountPiastres,
    currency: input.currency,
    payment_methods: cfg.integrationIds,
    items: [
      {
        name: input.itemName.slice(0, 100),
        amount: input.amountPiastres,
        description: input.itemDescription.slice(0, 200),
        quantity: 1,
      },
    ],
    billing_data: {
      apartment: 'NA',
      first_name: input.customer.firstName.slice(0, 50) || 'Student',
      last_name: input.customer.lastName.slice(0, 50) || 'FAYQ',
      street: 'NA',
      building: 'NA',
      phone_number: input.customer.phone || '+201000000000',
      city: 'Cairo',
      country: 'EG',
      email: input.customer.email,
      floor: 'NA',
      state: 'Cairo',
    },
    customer: {
      first_name: input.customer.firstName.slice(0, 50) || 'Student',
      last_name: input.customer.lastName.slice(0, 50) || 'FAYQ',
      email: input.customer.email,
    },
    special_reference: input.merchantOrderId,
    redirection_url: input.redirectionUrl,
    notification_url: input.notificationUrl,
  };

  let response: Response;
  try {
    response = await fetchWithTimeout(fetchFn, `${cfg.apiBase}/v1/intention/`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${cfg.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new ApiError(502, 'PAYMOB_UNAVAILABLE', 'Unable to reach Paymob right now.');
  }

  if (!response.ok) {
    throw new ApiError(502, 'PAYMOB_INTENTION_FAILED', 'Paymob rejected the checkout session.');
  }

  const json = (await response.json().catch(() => null)) as {
    id?: unknown;
    client_secret?: unknown;
  } | null;

  const intentionId = json?.id !== undefined && json?.id !== null ? String(json.id) : '';
  const clientSecret = typeof json?.client_secret === 'string' ? json.client_secret.trim() : '';

  if (!clientSecret) {
    throw new ApiError(502, 'PAYMOB_INTENTION_FAILED', 'Paymob did not return a client secret.');
  }

  const checkoutUrl =
    `${cfg.apiBase}/unifiedcheckout/?publicKey=${encodeURIComponent(cfg.publicKey)}` +
    `&clientSecret=${encodeURIComponent(clientSecret)}`;

  return { intentionId: intentionId || clientSecret.slice(0, 32), clientSecret, checkoutUrl };
}

export interface PaymobRefundOrVoidResult {
  transactionId: string;
  success: boolean;
}

export async function refundPaymobTransaction(
  cfg: PaymobConfig,
  input: { transactionId: string; amountPiastres: number },
  fetchFn: PaymobFetch = fetch,
): Promise<PaymobRefundOrVoidResult> {
  if (!cfg.secretKey) {
    throw new ApiError(503, 'PAYMOB_NOT_CONFIGURED', 'Paymob secret key is not configured.');
  }
  let response: Response;
  try {
    response = await fetchWithTimeout(fetchFn, `${cfg.apiBase}/api/acceptance/void_refund/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${cfg.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transaction_id: input.transactionId,
        amount_cents: input.amountPiastres,
      }),
    });
  } catch {
    throw new ApiError(502, 'PAYMOB_UNAVAILABLE', 'Unable to reach Paymob right now.');
  }
  if (!response.ok) {
    throw new ApiError(502, 'PAYMOB_REFUND_FAILED', 'Paymob rejected the refund request.');
  }
  const json = (await response.json().catch(() => null)) as {
    id?: unknown;
    success?: unknown;
    is_refunded?: unknown;
  } | null;
  if (json && json.success === false) {
    throw new ApiError(502, 'PAYMOB_REFUND_FAILED', 'Paymob did not approve the refund.');
  }
  const txId =
    json?.id !== undefined && json?.id !== null && String(json.id).trim()
      ? String(json.id).trim()
      : input.transactionId;
  return { transactionId: txId, success: true };
}

export async function voidPaymobTransaction(
  cfg: PaymobConfig,
  input: { transactionId: string },
  fetchFn: PaymobFetch = fetch,
): Promise<PaymobRefundOrVoidResult> {
  if (!cfg.secretKey) {
    throw new ApiError(503, 'PAYMOB_NOT_CONFIGURED', 'Paymob secret key is not configured.');
  }
  let response: Response;
  try {
    response = await fetchWithTimeout(fetchFn, `${cfg.apiBase}/api/acceptance/void_refund/void`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${cfg.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transaction_id: input.transactionId,
      }),
    });
  } catch {
    throw new ApiError(502, 'PAYMOB_UNAVAILABLE', 'Unable to reach Paymob right now.');
  }
  if (!response.ok) {
    throw new ApiError(502, 'PAYMOB_REFUND_FAILED', 'Paymob rejected the void request.');
  }
  const json = (await response.json().catch(() => null)) as {
    id?: unknown;
    success?: unknown;
    is_voided?: unknown;
  } | null;
  if (json && json.success === false) {
    throw new ApiError(502, 'PAYMOB_REFUND_FAILED', 'Paymob did not approve the void.');
  }
  const txId =
    json?.id !== undefined && json?.id !== null && String(json.id).trim()
      ? String(json.id).trim()
      : input.transactionId;
  return { transactionId: txId, success: true };
}
