import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { StorageClient } from '../../infra/storage.js';
import { createAnalyticsRouter } from './analytics.js';
import { createAuditRouter } from './audit.js';
import { createCouponsRouter } from './coupons.js';
import { createEnrollmentRouter } from './enrollment.js';
import { createAnnouncementsRouter } from './announcements.js';
import { createContentRouter } from './content.js';
import { createPreviewRouter } from './preview.js';
import { createExportsRouter } from './exports.js';
import { createAtRiskRouter } from './at-risk.js';
import { createReferralsRouter } from './referrals.js';
import { createSessionAnomalyRouter } from './session-anomaly.js';

export {
  mapAnnouncementSchoolYear,
  reorderCourseSectionsSafely,
  reorderSectionLessonsSafely,
  loadAuditActors,
} from './shared.js';

export function createPlatformOpsRouter(deps: {
  prisma: PrismaClient;
  storage?: StorageClient | null;
}) {
  const router = Router();
  const { prisma, storage } = deps;

  router.use(createAnalyticsRouter(prisma));
  router.use(createAuditRouter(prisma));
  router.use(createCouponsRouter(prisma));
  router.use(createEnrollmentRouter(prisma));
  router.use(createAnnouncementsRouter(prisma));
  router.use(createContentRouter(prisma));
  router.use(createPreviewRouter(prisma, storage));
  router.use(createExportsRouter(prisma));
  router.use(createAtRiskRouter(prisma));
  router.use(createReferralsRouter(prisma));
  router.use(createSessionAnomalyRouter(prisma));

  return router;
}
