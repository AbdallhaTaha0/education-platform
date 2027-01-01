import {
  requireAdminPermission,
  requireAuth,
  requireOrigin,
  requireSessionCsrf,
  requireSuperAdmin,
  rateLimit,
} from '../../identity/middleware.js';
import type { AdminPermission } from '../../identity/permissions.js';
import { ADMIN_CREATE_LIMIT } from '../../identity/rateLimit.js';

export function readGuardFor(...perms: AdminPermission[]) {
  return [requireAuth, requireAdminPermission(...perms)];
}

export function writeGuardFor(...perms: AdminPermission[]) {
  return [requireOrigin, requireAuth, requireAdminPermission(...perms), requireSessionCsrf];
}

export const superReadGuard = [requireAuth, requireSuperAdmin];
export const superWriteGuard = [requireOrigin, requireAuth, requireSuperAdmin, requireSessionCsrf];

export const writeGuard = writeGuardFor('courses.manage');
export const readGuard = readGuardFor('courses.manage');

export function limit() {
  return rateLimit('catalog-create', ADMIN_CREATE_LIMIT);
}
