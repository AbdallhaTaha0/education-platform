import { Router, type NextFunction, type Request, type Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { rateLimit, requireAdminPermission, requireAuth, requireOrigin, requireSessionCsrf } from '../identity/middleware.js';
import { auditBestEffort } from '../catalog/audit.js';
import { ApiError } from '../identity/errors.js';
import { normalizeEmail, normalizePhone } from '../identity/validation.js';
import { ok } from '../identity/service.js';

const asyncRoute = (handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => { handler(req, res).catch(next); };

const CONTACT_SELECT = { email: true, phone: true, addressAr: true, addressEn: true, version: true } as const;

function normalizeOptionalAddress(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid address.');
  if (/[\x00-\x1f\x7f]/.test(value)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid address.');
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 300) throw new ApiError(400, 'VALIDATION_ERROR', 'Address is too long.');
  return trimmed;
}

/** Public contact reads and guarded administration in the same Express backend. */
export function createSupportRouter(prisma: PrismaClient): Router {
  const router = Router();
  router.get('/contact', rateLimit('support-contact-read', { windowSec: 60, max: 60 }), asyncRoute(async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const contact = await prisma.supportContact.findUnique({ where: { id: 1 }, select: CONTACT_SELECT });
    res.json(ok({ contact }));
  }));
  router.put('/contact', requireOrigin, requireAuth, requireAdminPermission('support.manage'), requireSessionCsrf, rateLimit('support-contact-write', { windowSec: 60, max: 20 }), asyncRoute(async (req, res) => {
    const body = req.body as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid contact details.');
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some(key => !['email', 'phone', 'addressAr', 'addressEn', 'version'].includes(key))) throw new ApiError(400, 'INVALID_FIELD', 'Unknown contact field.');
    const email = normalizeEmail(input.email); const phone = normalizePhone(input.phone);
    const hasAddressAr = Object.prototype.hasOwnProperty.call(input, 'addressAr');
    const hasAddressEn = Object.prototype.hasOwnProperty.call(input, 'addressEn');
    const addressAr = hasAddressAr ? normalizeOptionalAddress(input.addressAr) : undefined;
    const addressEn = hasAddressEn ? normalizeOptionalAddress(input.addressEn) : undefined;
    if (!Number.isSafeInteger(input.version) || Number(input.version) < 0 || Number(input.version) >= 2147483647) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid contact version.');
    const contact = await prisma.$transaction(async tx => {
      if (Number(input.version) === 0) {
        const existing = await tx.supportContact.findUnique({ where: { id: 1 }, select: { id: true } });
        if (existing) throw new ApiError(409, 'OFFER_CHANGED', 'Contact details changed. Reload before saving.');
        try {
          return await tx.supportContact.create({
            data: { id: 1, email, phone, addressAr: addressAr ?? null, addressEn: addressEn ?? null, version: 1 },
            select: CONTACT_SELECT,
          });
        } catch (err) {
          const code = (err as { code?: string })?.code;
          const msg = err instanceof Error ? err.message : '';
          if (code === 'P2002' || /UNIQUE constraint failed/i.test(msg)) {
            throw new ApiError(409, 'OFFER_CHANGED', 'Contact details changed. Reload before saving.');
          }
          throw err;
        }
      }
      const updated = await tx.supportContact.updateMany({
        where: { id: 1, version: Number(input.version) },
        data: {
          email,
          phone,
          ...(hasAddressAr ? { addressAr } : {}),
          ...(hasAddressEn ? { addressEn } : {}),
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new ApiError(409, 'OFFER_CHANGED', 'Contact details changed. Reload before saving.');
      return tx.supportContact.findUniqueOrThrow({ where: { id: 1 }, select: CONTACT_SELECT });
    });
    const updatedFields = ['email', 'phone', ...(hasAddressAr ? ['addressAr'] : []), ...(hasAddressEn ? ['addressEn'] : [])];
    if (prisma.auditEvent) {
      await auditBestEffort(prisma, {
        actorUserId: req.auth!.userId,
        action: 'SUPPORT_CONTACT_UPDATED',
        entityType: 'SupportContact',
        entityId: '1',
        metadata: { version: contact.version, updatedFields },
      });
    }
    res.set('Cache-Control', 'no-store').json(ok({ contact }));
  }));
  return router;
}
