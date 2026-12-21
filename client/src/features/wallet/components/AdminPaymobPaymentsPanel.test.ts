import { describe, expect, it } from 'vitest';
import {
  canRefundPaymobPayment,
  paymobStatusLabel,
} from './AdminPaymobPaymentsPanel';

describe('AdminPaymobPaymentsPanel helpers (T-033)', () => {
  it('only allows refunding PAID transactions with a Paymob transaction ID', () => {
    expect(canRefundPaymobPayment({ status: 'PAID', paymobTransactionId: '10001' })).toBe(true);
    expect(canRefundPaymobPayment({ status: 'PAID', paymobTransactionId: null })).toBe(false);
    expect(canRefundPaymobPayment({ status: 'REFUNDED', paymobTransactionId: '10001' })).toBe(false);
    expect(canRefundPaymobPayment({ status: 'VOIDED', paymobTransactionId: '10001' })).toBe(false);
    expect(canRefundPaymobPayment({ status: 'PENDING', paymobTransactionId: '10001' })).toBe(false);
    expect(canRefundPaymobPayment({ status: 'FAILED', paymobTransactionId: '10001' })).toBe(false);
  });

  it('formats bilingual statuses cleanly', () => {
    expect(paymobStatusLabel('PAID', false)).toBe('Paid');
    expect(paymobStatusLabel('REFUNDED', true)).toBe('تم الاسترجاع');
    expect(paymobStatusLabel('VOIDED', false)).toBe('Voided');
  });
});
