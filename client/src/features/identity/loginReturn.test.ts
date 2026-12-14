import { describe, expect, it } from 'vitest';
import { afterLoginHash, isExpiredLoginReason, loginHashWithReturn } from './loginReturn';

describe('loginReturn', () => {
  it('builds and restores safe student return hashes', () => {
    const login = loginHashWithReturn('#/wallet/recharge?amount=200', true);
    expect(login).toContain('#/login?');
    expect(isExpiredLoginReason(login)).toBe(true);
    expect(afterLoginHash(login)).toBe('#/wallet/recharge?amount=200');

    const learn = loginHashWithReturn('#/learn/python-101');
    expect(isExpiredLoginReason(learn)).toBe(false);
    expect(afterLoginHash(learn)).toBe('#/learn/python-101');
  });

  it('preserves purchase redirect behavior', () => {
    const login = loginHashWithReturn('#/purchase/plan-123');
    expect(afterLoginHash(login)).toBe('#/purchase/plan-123');
  });

  it.each(['https://evil.com', '//evil.com', '#/admin', '#/admin/summary', 'javascript:alert(1)'])(
    'rejects unsafe or admin target %s',
    (unsafe) => {
      expect(loginHashWithReturn(unsafe)).toBe('#/login');
      expect(afterLoginHash(`#/login?next=${encodeURIComponent(unsafe)}`)).toBe('#/account');
    },
  );
});
