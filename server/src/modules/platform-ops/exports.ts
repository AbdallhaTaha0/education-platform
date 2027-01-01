import { Router } from 'express';
import type { Prisma, PrismaClient } from '@prisma/client';
import { ApiError } from '../identity/errors.js';
import { rateLimit } from '../identity/middleware.js';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { auditBestEffort } from '../catalog/audit.js';
import { actorId, adminReadFor } from './shared.js';
import { hasAdminPermission, type AdminPermission } from '../identity/permissions.js';

const EXPORT_ENTITY_PERMISSIONS: Record<string, readonly AdminPermission[]> = {
  students: ['students.view', 'students.manage'],
  'recharge-requests': ['recharge.review'],
  purchases: ['recharge.review', 'wallet.adjust'],
  subscriptions: ['students.enrollments', 'students.view'],
  'course-rosters': ['students.view', 'parent_reports.manage'],
};

export const CSV_MAX_ROWS = 5000;
const CSV_CHUNK_SIZE = 250;
const ALLOWED_ENTITIES = new Set([
  'students',
  'recharge-requests',
  'purchases',
  'subscriptions',
  'course-rosters',
  'audit-logs',
]);

/** Escape a CSV cell and neutralize spreadsheet formula injection (=, +, -, @, leading whitespace/newline). */
export function escapeCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^(?:[\t\r\n]|[\s\u00A0]*[=+\-@])/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function buildCsv(headers: string[], rows: unknown[][]): string {
  return (
    '\uFEFF' +
    [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\r\n')
  );
}

function parseDateBound(raw: unknown, endOfDay: boolean): Date | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid date filter.');
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
    : trimmed;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid date filter.');
  }
  return parsed;
}

function toIso(d: Date | null | undefined): string {
  return d ? d.toISOString() : '';
}

export function createExportsRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get(
    '/admin/ops/exports/:entity',
    ...adminReadFor('exports.download'),
    rateLimit('admin-export-csv', { windowSec: 60, max: 20 }),
    async (req, res, next) => {
      try {
        const entity = String(req.params['entity'] ?? '').trim();
        if (!ALLOWED_ENTITIES.has(entity)) {
          throw new ApiError(404, 'NOT_FOUND', 'Export entity not found.');
        }
        if (entity === 'audit-logs') {
          if (!req.auth?.isSuperAdmin) {
            throw new ApiError(403, 'SUPER_ADMIN_REQUIRED', 'Super administrator access is required.');
          }
        } else {
          const requiredDomain = EXPORT_ENTITY_PERMISSIONS[entity];
          if (!requiredDomain || !hasAdminPermission(req.auth, requiredDomain)) {
            throw new ApiError(403, 'PERMISSION_DENIED', 'You do not have permission to export this entity.');
          }
        }

        const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 100) : '';
        const status = typeof req.query['status'] === 'string' ? req.query['status'].trim() : '';
        const channel = typeof req.query['channel'] === 'string' ? req.query['channel'].trim() : '';
        const courseId = typeof req.query['courseId'] === 'string' ? req.query['courseId'].trim() : '';
        const action = typeof req.query['action'] === 'string' ? req.query['action'].trim() : '';
        const entityType = typeof req.query['entityType'] === 'string' ? req.query['entityType'].trim() : '';
        const actorUserId = typeof req.query['actorUserId'] === 'string' ? req.query['actorUserId'].trim() : '';
        const from = parseDateBound(req.query['from'], false);
        const to = parseDateBound(req.query['to'], true);

        let headers: string[] = [];
        const rows: unknown[][] = [];
        let truncated = false;

        if (entity === 'students') {
          headers = ['id', 'displayName', 'email', 'phone', 'status', 'disabledAt', 'disabledReason', 'createdAt'];
          const where: Prisma.UserWhereInput = {
            role: 'STUDENT',
            ...(status === 'active' ? { disabledAt: null } : status === 'disabled' ? { disabledAt: { not: null } } : {}),
            ...(q
              ? {
                  OR: [
                    { displayName: { contains: q } },
                    { email: { contains: q } },
                    { phone: { contains: q } },
                  ],
                }
              : {}),
            ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
          };
          let cursor: string | undefined;
          while (rows.length < CSV_MAX_ROWS) {
            const take = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length + 1);
            const batch = await prisma.user.findMany({
              where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
              orderBy: { id: 'asc' },
              take,
              select: {
                id: true,
                displayName: true,
                email: true,
                phone: true,
                disabledAt: true,
                disabledReason: true,
                createdAt: true,
              },
            });
            const limit = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length);
            const slice = batch.slice(0, limit);
            for (const u of slice) {
              rows.push([
                u.id,
                u.displayName,
                u.email,
                u.phone,
                u.disabledAt ? 'DISABLED' : 'ACTIVE',
                toIso(u.disabledAt),
                u.disabledReason ?? '',
                toIso(u.createdAt),
              ]);
            }
            if (rows.length >= CSV_MAX_ROWS && batch.length > limit) {
              truncated = true;
              break;
            }
            if (batch.length < take) break;
            cursor = slice[slice.length - 1]?.id;
            if (!cursor) break;
          }
        } else if (entity === 'recharge-requests') {
          headers = [
            'id',
            'studentId',
            'studentName',
            'studentEmail',
            'amountPiastres',
            'amountEgp',
            'channel',
            'status',
            'referenceNorm',
            'senderName',
            'senderPhone',
            'transferDate',
            'reviewerId',
            'reviewedAt',
            'rejectReason',
            'createdAt',
          ];
          const where: Prisma.RechargeRequestWhereInput = {
            ...(status === 'PENDING' || status === 'APPROVED' || status === 'REJECTED' ? { status } : {}),
            ...(channel === 'INSTAPAY' || channel === 'BANK_TRANSFER' || channel === 'MOBILE_WALLET' ? { channel } : {}),
            ...(q
              ? {
                  OR: [
                    { senderName: { contains: q } },
                    { senderPhone: { contains: q } },
                    { referenceNorm: { contains: q } },
                    { student: { displayName: { contains: q } } },
                    { student: { email: { contains: q } } },
                  ],
                }
              : {}),
            ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
          };
          let cursorId: string | null = null;
          while (rows.length < CSV_MAX_ROWS) {
            const take = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length + 1);
            const cursorOpt: { cursor?: { id: string }; skip?: number } = cursorId
              ? { cursor: { id: cursorId }, skip: 1 }
              : {};
            const batch = await prisma.rechargeRequest.findMany({
              where,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              ...cursorOpt,
              take,
              select: {
                id: true,
                studentId: true,
                amountPiastres: true,
                channel: true,
                status: true,
                referenceNorm: true,
                senderName: true,
                senderPhone: true,
                transferDate: true,
                reviewerId: true,
                reviewedAt: true,
                rejectReason: true,
                createdAt: true,
                student: { select: { displayName: true, email: true } },
              },
            });
            const limit = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length);
            const slice = batch.slice(0, limit);
            for (const r of slice) {
              rows.push([
                r.id,
                r.studentId,
                r.student?.displayName ?? '',
                r.student?.email ?? '',
                r.amountPiastres,
                (r.amountPiastres / 100).toFixed(2),
                r.channel,
                r.status,
                r.referenceNorm,
                r.senderName,
                r.senderPhone,
                toIso(r.transferDate),
                r.reviewerId ?? '',
                toIso(r.reviewedAt),
                r.rejectReason ?? '',
                toIso(r.createdAt),
              ]);
            }
            if (rows.length >= CSV_MAX_ROWS && batch.length > limit) {
              truncated = true;
              break;
            }
            if (batch.length < take) break;
            const last = slice[slice.length - 1];
            if (!last) break;
            cursorId = last.id;
          }
        } else if (entity === 'purchases') {
          headers = [
            'id',
            'studentId',
            'studentName',
            'studentEmail',
            'courseId',
            'planId',
            'pricePiastres',
            'priceEgp',
            'accessMode',
            'durationDays',
            'accessEndsAt',
            'createdAt',
          ];
          const where: Prisma.PurchaseWhereInput = {
            ...(courseId ? { courseId } : {}),
            ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
          };
          let cursorId: string | null = null;
          while (rows.length < CSV_MAX_ROWS) {
            const take = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length + 1);
            const cursorOpt: { cursor?: { id: string }; skip?: number } = cursorId
              ? { cursor: { id: cursorId }, skip: 1 }
              : {};
            const batch = await prisma.purchase.findMany({
              where,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              ...cursorOpt,
              take,
              select: {
                id: true,
                studentId: true,
                courseId: true,
                planId: true,
                pricePiastres: true,
                accessMode: true,
                durationDays: true,
                accessEndsAt: true,
                createdAt: true,
                student: { select: { displayName: true, email: true } },
              },
            });
            const limit = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length);
            const slice = batch.slice(0, limit);
            for (const p of slice) {
              rows.push([
                p.id,
                p.studentId,
                p.student?.displayName ?? '',
                p.student?.email ?? '',
                p.courseId,
                p.planId,
                p.pricePiastres,
                (p.pricePiastres / 100).toFixed(2),
                p.accessMode,
                p.durationDays ?? '',
                toIso(p.accessEndsAt),
                toIso(p.createdAt),
              ]);
            }
            if (rows.length >= CSV_MAX_ROWS && batch.length > limit) {
              truncated = true;
              break;
            }
            if (batch.length < take) break;
            const last = slice[slice.length - 1];
            if (!last) break;
            cursorId = last.id;
          }
        } else if (entity === 'subscriptions' || entity === 'course-rosters') {
          headers =
            entity === 'course-rosters'
              ? ['courseId', 'courseTitleAr', 'courseTitleEn', 'studentId', 'studentName', 'studentEmail', 'studentPhone', 'startsAt', 'expiresAt', 'packageDerived']
              : ['id', 'studentId', 'studentName', 'studentEmail', 'courseId', 'purchaseId', 'packagePurchaseId', 'packageDerived', 'startsAt', 'expiresAt', 'revokedAt', 'revokedByUserId', 'revokedReason', 'createdAt'];
          const now = new Date();
          const where: Prisma.SubscriptionWhereInput = {
            ...(courseId ? { courseId } : {}),
            ...(entity === 'course-rosters' ? { revokedAt: null } : {}),
            ...(status === 'active'
              ? { revokedAt: null, startsAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
              : status === 'revoked'
                ? { revokedAt: { not: null } }
                : status === 'expired'
                  ? { revokedAt: null, expiresAt: { lte: now } }
                  : {}),
            ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
          };
          const courseMap = new Map<string, { titleAr: string; titleEn: string }>();
          let cursorId: string | null = null;
          while (rows.length < CSV_MAX_ROWS) {
            const take = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length + 1);
            const cursorOpt: { cursor?: { id: string }; skip?: number } = cursorId
              ? { cursor: { id: cursorId }, skip: 1 }
              : {};
            const batch = await prisma.subscription.findMany({
              where,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              ...cursorOpt,
              take,
              select: {
                id: true,
                studentId: true,
                courseId: true,
                purchaseId: true,
                packagePurchaseId: true,
                startsAt: true,
                expiresAt: true,
                revokedAt: true,
                revokedByUserId: true,
                revokedReason: true,
                createdAt: true,
                student: { select: { displayName: true, email: true, phone: true } },
              },
            });
            const limit = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length);
            const slice = batch.slice(0, limit);
            if (entity === 'course-rosters') {
              const missingIds = [...new Set(slice.map((s) => s.courseId).filter((id) => !courseMap.has(id)))];
              for (const idChunk of chunkForIn(missingIds, 1)) {
                const courses = await prisma.course.findMany({
                  where: { id: { in: idChunk } },
                  select: { id: true, titleAr: true, titleEn: true },
                });
                for (const c of courses) courseMap.set(c.id, c);
              }
            }
            for (const s of slice) {
              if (entity === 'course-rosters') {
                const c = courseMap.get(s.courseId);
                rows.push([
                  s.courseId,
                  c?.titleAr ?? '',
                  c?.titleEn ?? '',
                  s.studentId,
                  s.student?.displayName ?? '',
                  s.student?.email ?? '',
                  s.student?.phone ?? '',
                  toIso(s.startsAt),
                  toIso(s.expiresAt),
                  s.packagePurchaseId !== null ? 'true' : 'false',
                ]);
              } else {
                rows.push([
                  s.id,
                  s.studentId,
                  s.student?.displayName ?? '',
                  s.student?.email ?? '',
                  s.courseId,
                  s.purchaseId ?? '',
                  s.packagePurchaseId ?? '',
                  s.packagePurchaseId !== null ? 'true' : 'false',
                  toIso(s.startsAt),
                  toIso(s.expiresAt),
                  toIso(s.revokedAt),
                  s.revokedByUserId ?? '',
                  s.revokedReason ?? '',
                  toIso(s.createdAt),
                ]);
              }
            }
            if (rows.length >= CSV_MAX_ROWS && batch.length > limit) {
              truncated = true;
              break;
            }
            if (batch.length < take) break;
            const last = slice[slice.length - 1];
            if (!last) break;
            cursorId = last.id;
          }
        } else if (entity === 'audit-logs') {
          headers = ['id', 'action', 'actorUserId', 'entityType', 'entityId', 'createdAt', 'metadata'];
          const where: Prisma.AuditEventWhereInput = {
            ...(action ? { action: { contains: action } } : {}),
            ...(actorUserId ? { actorUserId } : {}),
            ...(entityType ? { entityType } : {}),
            ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
          };
          let cursorId: string | null = null;
          while (rows.length < CSV_MAX_ROWS) {
            const take = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length + 1);
            const cursorOpt: { cursor?: { id: string }; skip?: number } = cursorId
              ? { cursor: { id: cursorId }, skip: 1 }
              : {};
            const batch = await prisma.auditEvent.findMany({
              where,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              ...cursorOpt,
              take,
              select: {
                id: true,
                action: true,
                actorUserId: true,
                entityType: true,
                entityId: true,
                createdAt: true,
                metadata: true,
              },
            });
            const limit = Math.min(CSV_CHUNK_SIZE, CSV_MAX_ROWS - rows.length);
            const slice = batch.slice(0, limit);
            for (const ev of slice) {
              rows.push([
                ev.id,
                ev.action,
                ev.actorUserId,
                ev.entityType,
                ev.entityId,
                toIso(ev.createdAt),
                ev.metadata ? JSON.stringify(ev.metadata) : '',
              ]);
            }
            if (rows.length >= CSV_MAX_ROWS && batch.length > limit) {
              truncated = true;
              break;
            }
            if (batch.length < take) break;
            const last = slice[slice.length - 1];
            if (!last) break;
            cursorId = last.id;
          }
        }

        await auditBestEffort(prisma, {
          actorUserId: actorId(req),
          action: 'ADMIN_CSV_EXPORTED',
          entityType: 'Export',
          entityId: entity,
          metadata: { entity, rowCount: rows.length, truncated },
        });

        const dateStamp = new Date().toISOString().slice(0, 10);
        const csv = buildCsv(headers, rows);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="fayq-${entity}-${dateStamp}.csv"`);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Export-Truncated', truncated ? 'true' : 'false');
        res.status(200).send(csv);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
