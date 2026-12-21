import { describe, expect, it } from 'vitest';
import { afterLoginHash, isExpiredLoginReason, loginHashWithReturn } from './loginReturn';

describe('loginReturn', () => {
  it('builds and restores safe student return hashes', () => {
    const login = loginHashWithReturn('#/checkout?type=package&id=pkg-1', true);
    expect(login).toContain('#/login?');
    expect(isExpiredLoginReason(login)).toBe(true);
    expect(afterLoginHash(login)).toBe('#/checkout?type=package&id=pkg-1');

    const learn = loginHashWithReturn('#/learn/python-101');
    expect(isExpiredLoginReason(learn)).toBe(false);
    expect(afterLoginHash(learn)).toBe('#/learn/python-101');
  });

  it('does not return to disabled wallet/recharge route after login', () => {
    expect(afterLoginHash(loginHashWithReturn('#/wallet/recharge?amount=200'))).toBe('#/account');
  });

  it('preserves purchase redirect behavior', () => {
    const login = loginHashWithReturn('#/purchase/plan-123');
    expect(afterLoginHash(login)).toBe('#/purchase/plan-123');
  });

  it('normalizes trailing slashes and static route casing on student return hashes', () => {
    expect(loginHashWithReturn('#/wallet/')).toBe('#/login?next=%23%2Fwallet');
    expect(afterLoginHash('#/login?next=%23%2FWallet%2F')).toBe('#/wallet');
    expect(afterLoginHash('#/login?next=%23%2Flearn%2FPython-101%2F%3Flesson%3Dl1')).toBe(
      '#/learn/Python-101?lesson=l1',
    );
  });

  it.each(['https://evil.com', '//evil.com', '#/admin', '#/admin/summary', 'javascript:alert(1)'])(
    'rejects unsafe or admin target %s',
    (unsafe) => {
      expect(loginHashWithReturn(unsafe)).toBe('#/login');
      expect(afterLoginHash(`#/login?next=${encodeURIComponent(unsafe)}`)).toBe('#/account');
    },
  );
});
