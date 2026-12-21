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
    response = await fetchFn(`${cfg.apiBase}/v1/intention/`, {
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
