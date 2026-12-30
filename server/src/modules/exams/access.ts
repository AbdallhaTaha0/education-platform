import type { PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { normalizeGrade, loadStudentSchoolYear, type CanonicalGrade } from '../wallet/purchase/grade-match.js';

export type ExamPhase = 'UPCOMING' | 'LIVE' | 'ENDED';
export type ExamAccessMode = 'OPEN_FOR_GRADE' | 'LINKED_COURSES' | 'LINKED_PACKAGES' | 'HYBRID';
export type ExamPricingMode = 'FREE' | 'PAID';
export type ExamResultReleaseMode = 'IMMEDIATE' | 'AFTER_END' | 'SCHEDULED';

export type ExamAccessReason =
  | 'ELIGIBLE'
  | 'ACCOUNT_DISABLED'
  | 'FORBIDDEN'
  | 'GRADE_REQUIRED'
  | 'GRADE_MISMATCH'
  | 'COURSE_SUBSCRIPTION_REQUIRED'
  | 'PACKAGE_SUBSCRIPTION_REQUIRED'
  | 'PAYMENT_REQUIRED';

export interface ExamAccessEvaluation {
  eligible: boolean;
  reason: ExamAccessReason;
  unlockedVia: 'FREE' | 'SUBSCRIPTION' | 'ENTITLEMENT' | null;
  studentGrade: CanonicalGrade | null;
  requiredGrade: CanonicalGrade | null;
  hasLinkedSubscription: boolean;
  hasEntitlement: boolean;
}

export function examPhase(
  exam: { startsAt: Date; endsAt: Date },
  nowMs: number,
): ExamPhase {
  if (nowMs < exam.startsAt.getTime()) return 'UPCOMING';
  if (nowMs >= exam.endsAt.getTime()) return 'ENDED';
  return 'LIVE';
}

export function isResultReleased(
  exam: { endsAt: Date; resultReleaseMode: string; resultsReleaseAt: Date | null },
  nowMs: number,
): boolean {
  if (exam.resultReleaseMode === 'IMMEDIATE') return true;
  if (exam.resultReleaseMode === 'SCHEDULED' && exam.resultsReleaseAt) {
    return nowMs >= exam.resultsReleaseAt.getTime();
  }
  return nowMs >= exam.endsAt.getTime();
}

export async function evaluateStudentExamAccess(
  db: PrismaClient,
  exam: {
    id: string;
    grade: string | null;
    requireGradeMatch: boolean;
    accessMode: string;
    pricingMode: string;
    pricePiastres: number;
    courseLinks?: Array<{ courseId: string }>;
    packageLinks?: Array<{ packageId: string }>;
  },
  studentId: string,
  nowMs: number,
): Promise<ExamAccessEvaluation> {
  const user = await db.user.findUnique({
    where: { id: studentId },
    select: { role: true, disabledAt: true },
  });
  if (!user || user.role !== 'STUDENT') {
    return {
      eligible: false,
      reason: 'FORBIDDEN',
      unlockedVia: null,
      studentGrade: null,
      requiredGrade: normalizeGrade(exam.grade),
      hasLinkedSubscription: false,
      hasEntitlement: false,
    };
  }
  if (user.disabledAt !== null) {
    return {
      eligible: false,
      reason: 'ACCOUNT_DISABLED',
      unlockedVia: null,
      studentGrade: null,
      requiredGrade: normalizeGrade(exam.grade),
      hasLinkedSubscription: false,
      hasEntitlement: false,
    };
  }

  const requiredGrade = normalizeGrade(exam.grade);
  const studentGrade = normalizeGrade(await loadStudentSchoolYear(db, studentId));

  if (requiredGrade && exam.requireGradeMatch) {
    if (!studentGrade) {
      return {
        eligible: false,
        reason: 'GRADE_REQUIRED',
        unlockedVia: null,
        studentGrade,
        requiredGrade,
        hasLinkedSubscription: false,
        hasEntitlement: false,
      };
    }
    if (studentGrade !== requiredGrade) {
      return {
        eligible: false,
        reason: 'GRADE_MISMATCH',
        unlockedVia: null,
        studentGrade,
        requiredGrade,
        hasLinkedSubscription: false,
        hasEntitlement: false,
      };
    }
  }

  const nowDate = new Date(nowMs);
  const linkedCourseIds = (exam.courseLinks ?? []).map((l) => l.courseId);
  const linkedPackageIds = (exam.packageLinks ?? []).map((l) => l.packageId);

  let hasLinkedCourseSub = false;
  for (const chunk of chunkForIn(linkedCourseIds, 4)) {
    const sub = await db.subscription.findFirst({
      where: {
        studentId,
        courseId: { in: chunk },
        revokedAt: null,
        startsAt: { lte: nowDate },
        OR: [{ expiresAt: null }, { expiresAt: { gt: nowDate } }],
      },
      select: { id: true },
    });
    if (sub) {
      hasLinkedCourseSub = true;
      break;
    }
  }

  let hasLinkedPkgSub = false;
  for (const chunk of chunkForIn(linkedPackageIds, 3)) {
    const pp = await db.packagePurchase.findFirst({
      where: {
        studentId,
        packageId: { in: chunk },
        endsAt: { gt: nowDate },
      },
      select: { id: true },
    });
    if (pp) {
      hasLinkedPkgSub = true;
      break;
    }
  }

  const hasLinkedSubscription = hasLinkedCourseSub || hasLinkedPkgSub;

  const entitlement = await db.comprehensiveExamEntitlement.findFirst({
    where: {
      examId: exam.id,
      studentId,
      revokedAt: null,
    },
    select: { id: true },
  });
  const hasEntitlement = Boolean(entitlement);

  const isPaid = exam.pricingMode === 'PAID' && exam.pricePiastres > 0;
  const mode = exam.accessMode as ExamAccessMode;

  if (mode === 'HYBRID') {
    if (hasLinkedSubscription) {
      return {
        eligible: true,
        reason: 'ELIGIBLE',
        unlockedVia: 'SUBSCRIPTION',
        studentGrade,
        requiredGrade,
        hasLinkedSubscription,
        hasEntitlement,
      };
    }
    if (hasEntitlement || !isPaid) {
      return {
        eligible: true,
        reason: 'ELIGIBLE',
        unlockedVia: hasEntitlement ? 'ENTITLEMENT' : 'FREE',
        studentGrade,
        requiredGrade,
        hasLinkedSubscription,
        hasEntitlement,
      };
    }
    return {
      eligible: false,
      reason: 'PAYMENT_REQUIRED',
      unlockedVia: null,
      studentGrade,
      requiredGrade,
      hasLinkedSubscription,
      hasEntitlement,
    };
  }

  if (mode === 'LINKED_COURSES') {
    if (!hasLinkedCourseSub && !hasEntitlement) {
      return {
        eligible: false,
        reason: 'COURSE_SUBSCRIPTION_REQUIRED',
        unlockedVia: null,
        studentGrade,
        requiredGrade,
        hasLinkedSubscription,
        hasEntitlement,
      };
    }
    if (isPaid && !hasEntitlement) {
      return {
        eligible: false,
        reason: 'PAYMENT_REQUIRED',
        unlockedVia: null,
        studentGrade,
        requiredGrade,
        hasLinkedSubscription,
        hasEntitlement,
      };
    }
    return {
      eligible: true,
      reason: 'ELIGIBLE',
      unlockedVia: hasEntitlement ? 'ENTITLEMENT' : 'SUBSCRIPTION',
      studentGrade,
      requiredGrade,
      hasLinkedSubscription,
      hasEntitlement,
    };
  }

  if (mode === 'LINKED_PACKAGES') {
    if (!hasLinkedPkgSub && !hasEntitlement) {
      return {
        eligible: false,
        reason: 'PACKAGE_SUBSCRIPTION_REQUIRED',
        unlockedVia: null,
        studentGrade,
        requiredGrade,
        hasLinkedSubscription,
        hasEntitlement,
      };
    }
    if (isPaid && !hasEntitlement) {
      return {
        eligible: false,
        reason: 'PAYMENT_REQUIRED',
        unlockedVia: null,
        studentGrade,
        requiredGrade,
        hasLinkedSubscription,
        hasEntitlement,
      };
    }
    return {
      eligible: true,
      reason: 'ELIGIBLE',
      unlockedVia: hasEntitlement ? 'ENTITLEMENT' : 'SUBSCRIPTION',
      studentGrade,
      requiredGrade,
      hasLinkedSubscription,
      hasEntitlement,
    };
  }

  // Default: OPEN_FOR_GRADE
  if (isPaid && !hasEntitlement) {
    return {
      eligible: false,
      reason: 'PAYMENT_REQUIRED',
      unlockedVia: null,
      studentGrade,
      requiredGrade,
      hasLinkedSubscription,
      hasEntitlement,
    };
  }
  return {
    eligible: true,
    reason: 'ELIGIBLE',
    unlockedVia: hasEntitlement ? 'ENTITLEMENT' : 'FREE',
    studentGrade,
    requiredGrade,
    hasLinkedSubscription,
    hasEntitlement,
  };
}
