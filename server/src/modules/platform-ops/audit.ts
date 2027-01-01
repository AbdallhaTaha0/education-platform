import { Router } from 'express';
import type { Prisma, PrismaClient } from '@prisma/client';
import { ApiError, ok } from '../identity/errors.js';
import { superAdminRead, loadAuditActors } from './shared.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export function createAuditRouter(prisma: PrismaClient): Router {
  const router = Router();

  /** Admin audit log viewer: cursor-paginated events with filters (G9 unknown-actor fix). */
  router.get('/admin/ops/audit-logs', ...superAdminRead, async (req, res, next) => {
    try {
      const rawLimit = req.query['limit'];
      const limit = rawLimit === undefined ? 40 : Math.min(100, Math.max(10, Number(rawLimit) || 40));
      const action = typeof req.query['action'] === 'string' ? req.query['action'].trim() : '';
      const actorUserId = typeof req.query['actorUserId'] === 'string' ? req.query['actorUserId'].trim() : '';
      const entityType = typeof req.query['entityType'] === 'string' ? req.query['entityType'].trim() : '';
      const entityId = typeof req.query['entityId'] === 'string' ? req.query['entityId'].trim() : '';
      const cursorId = typeof req.query['cursor'] === 'string' ? req.query['cursor'].trim() : '';
      const from = parseDateBound(req.query['from'], false);
      const to = parseDateBound(req.query['to'], true);

      if (from && to && from > to) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'from date must be before or equal to to date.');
      }

      let cursorRow: { id: string; createdAt: Date } | null = null;
      if (cursorId) {
        if (!UUID_RE.test(cursorId)) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid cursor.');
        }
        cursorRow = await prisma.auditEvent.findUnique({
          where: { id: cursorId },
          select: { id: true, createdAt: true },
        });
        if (!cursorRow) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid cursor.');
        }
      }

      const where: Prisma.AuditEventWhereInput = {
        ...(action ? { action: { contains: action } } : {}),
        ...(actorUserId ? { actorUserId } : {}),
        ...(entityType ? { entityType } : {}),
        ...(entityId ? { entityId } : {}),
        ...(from || to
          ? {
              createdAt: {
                ...(from ? { gte: from } : {}),
                ...(to ? { lte: to } : {}),
              },
            }
          : {}),
        ...(cursorRow
          ? {
              OR: [
                { createdAt: { lt: cursorRow.createdAt } },
                { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } },
              ],
            }
          : {}),
      };

      const rows = await prisma.auditEvent.findMany({
        where: Object.keys(where).length > 0 ? where : undefined,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      const pageRows = rows.slice(0, limit);
      const nextCursor = rows.length > limit ? pageRows[pageRows.length - 1]!.id : null;
      const actorIds = [...new Set(pageRows.map((r) => r.actorUserId).filter(Boolean))];
      const actorMap = await loadAuditActors(prisma, actorIds);
      res.setHeader('Cache-Control', 'no-store');
      res.json(
        ok({
          events: pageRows.map((r) => ({
            id: r.id,
            action: r.action,
            entityType: r.entityType,
            entityId: r.entityId,
            metadata: r.metadata,
            createdAt: r.createdAt.toISOString(),
            actor: actorMap.get(r.actorUserId) ?? {
              id: r.actorUserId,
              displayName: r.actorUserId === 'system' ? 'System' : r.actorUserId.slice(0, 8),
              email: '',
              role: r.actorUserId === 'system' ? 'SYSTEM' : 'UNKNOWN',
            },
          })),
          nextCursor,
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
