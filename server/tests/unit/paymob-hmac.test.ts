import { describe, expect, it } from 'vitest';
import {
  computePaymobTransactionHmac,
  verifyPaymobTransactionHmac,
} from '../../src/modules/payments/hmac.js';

const sampleTxObj = {
  amount_cents: 45000,
  created_at: '2026-12-21T16:00:00.000000',
  currency: 'EGP',
  error_occured: false,
  has_parent_transaction: false,
  id: 987654321,
  integration_id: 4812345,
  is_3d_secure: true,
  is_auth: false,
  is_capture: false,
  is_refunded: false,
  is_standalone_payment: true,
  is_voided: false,
  order: { id: 123456789, merchant_order_id: 'fayq-test-order-1' },
  owner: 112233,
  pending: false,
  source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
  success: true,
};

describe('Paymob TRANSACTION HMAC-SHA512 verification', () => {
  const secret = 'test-hmac-secret-key-paymob-123456';

  it('accepts a valid canonical 20-field HMAC-SHA512 signature', () => {
    const sig = computePaymobTransactionHmac(sampleTxObj, secret);
    expect(sig).toMatch(/^[0-9a-f]{128}$/);
    expect(verifyPaymobTransactionHmac(sampleTxObj, sig, secret)).toBe(true);
    expect(verifyPaymobTransactionHmac(sampleTxObj, sig.toUpperCase(), secret)).toBe(true);
  });

  it('rejects a tampered amount_cents', () => {
    const sig = computePaymobTransactionHmac(sampleTxObj, secret);
    const tampered = { ...sampleTxObj, amount_cents: 100 };
    expect(verifyPaymobTransactionHmac(tampered, sig, secret)).toBe(false);
  });

  it('rejects a wrong secret', () => {
    const sig = computePaymobTransactionHmac(sampleTxObj, secret);
    expect(verifyPaymobTransactionHmac(sampleTxObj, sig, 'different-secret')).toBe(false);
  });

  it('rejects missing, short, or non-hex signatures', () => {
    expect(verifyPaymobTransactionHmac(sampleTxObj, undefined, secret)).toBe(false);
    expect(verifyPaymobTransactionHmac(sampleTxObj, '', secret)).toBe(false);
    expect(verifyPaymobTransactionHmac(sampleTxObj, 'deadbeef', secret)).toBe(false);
    expect(verifyPaymobTransactionHmac(sampleTxObj, 'z'.repeat(128), secret)).toBe(false);
  });

  it('handles missing/null nested fields consistently', () => {
    const minimal = { ...sampleTxObj, source_data: { pan: null, sub_type: undefined, type: 'wallet' } };
    const sig = computePaymobTransactionHmac(minimal, secret);
    expect(verifyPaymobTransactionHmac(minimal, sig, secret)).toBe(true);
  });
});
