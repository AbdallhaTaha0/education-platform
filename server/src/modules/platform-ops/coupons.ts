import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { registerAdminCouponRoutes } from './coupons/admin-routes.js';
import { registerStudentCouponRoutes } from './coupons/student-routes.js';

export function createCouponsRouter(prisma: PrismaClient): Router {
  const router = Router();
  registerAdminCouponRoutes(router, prisma);
  registerStudentCouponRoutes(router, prisma);
  return router;
}
