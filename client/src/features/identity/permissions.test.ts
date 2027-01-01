import { describe, expect, it } from 'vitest';
import {
  ADMIN_PERMISSIONS,
  ADMIN_PRESETS,
  getDefaultAdminRoute,
  hasAdminPermission,
  isSuperAdmin,
  presetLabel,
} from './permissions';

describe('admin permissions helpers', () => {
  it('recognizes super admins and grants all permissions', () => {
    const superAdmin = { role: 'ADMIN' as const, isSuperAdmin: true, permissions: [] };
    expect(isSuperAdmin(superAdmin)).toBe(true);
    for (const perm of ADMIN_PERMISSIONS) {
      expect(hasAdminPermission(superAdmin, perm)).toBe(true);
    }
    expect(getDefaultAdminRoute(superAdmin)).toBe('#/admin/summary');
  });

  it('restricts sub-admins strictly to their granted permissions', () => {
    const grader = {
      role: 'ADMIN' as const,
      isSuperAdmin: false,
      permissions: ['grading.review', 'students.view'],
    };
    expect(isSuperAdmin(grader)).toBe(false);
    expect(hasAdminPermission(grader, 'grading.review')).toBe(true);
    expect(hasAdminPermission(grader, ['recharge.review', 'grading.review'])).toBe(true);
    expect(hasAdminPermission(grader, 'recharge.review')).toBe(false);
    expect(hasAdminPermission(grader, ['recharge.review', 'wallet.adjust'])).toBe(false);
    expect(getDefaultAdminRoute(grader)).toBe('#/admin/exams');
  });

  it('blocks students from all admin permissions', () => {
    const student = { role: 'STUDENT' as const, isSuperAdmin: true, permissions: [...ADMIN_PERMISSIONS] };
    expect(isSuperAdmin(student)).toBe(false);
    expect(hasAdminPermission(student, 'dashboard.view')).toBe(false);
    expect(getDefaultAdminRoute(student)).toBe('#/dashboard');
  });

  it('falls back to account profile when a sub-admin has no route permissions', () => {
    const bareSubAdmin = { role: 'ADMIN' as const, isSuperAdmin: false, permissions: [] };
    expect(getDefaultAdminRoute(bareSubAdmin)).toBe('#/account/profile');
  });

  it('keeps preset permissions valid and provides localized labels', () => {
    const valid = new Set<string>(ADMIN_PERMISSIONS);
    for (const preset of ADMIN_PRESETS) {
      for (const perm of preset.permissions) {
        expect(valid.has(perm)).toBe(true);
      }
    }
    expect(presetLabel('SUPER_ADMIN', false)).toBe('Super Admin');
    expect(presetLabel('GRADER', true)).toBe('مصحح / مساعد');
    expect(presetLabel(null, false)).toBe('Custom');
  });
});
