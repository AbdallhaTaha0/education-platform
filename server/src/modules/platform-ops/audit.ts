import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { ok } from '../identity/errors.js';
import { adminRead, loadAuditActors } from './shared.js';

export function createAuditRouter(prisma: PrismaClient): Router {
  const router = Router();

  /** Admin audit log viewer: latest 50 events with optional action/search filter. */
  router.get('/admin/ops/audit-logs', ...adminRead, async (req, res, next) => {
    try {
      const limit = Math.min(100, Math.max(10, Number(req.query['limit'] ?? 40) || 40));
      const action = typeof req.query['action'] === 'string' ? req.query['action'].trim() : '';
      const rows = await prisma.auditEvent.findMany({
        where: action ? { action: { contains: action } } : undefined,
        orderBy: { createdAt: 'desc' },
        take: limit,
      });
      const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter(Boolean))];
      const actorMap = await loadAuditActors(prisma, actorIds);
      res.json(
        ok({
          events: rows.map((r) => ({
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
              role: 'ADMIN',
            },
          })),
        }),
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
