import type { EntitlementDecision } from '../types.js';

export type DashboardNextAction =
  | {
      kind: 'RESUME_LESSON';
      lessonId: string;
      lessonTitleAr: string;
      lessonTitleEn: string;
      positionSeconds: number;
    }
  | {
      kind: 'COMPLETE_ASSESSMENT';
      assessmentId: string;
      lessonId: string;
      lessonTitleAr: string;
      lessonTitleEn: string;
    }
  | {
      kind: 'START_LESSON';
      lessonId: string;
      lessonTitleAr: string;
      lessonTitleEn: string;
    }
  | { kind: 'COMPLETED' };

export interface DashboardStudySummary {
  watchSecondsLast7Days: number;
  lessonsCompletedLast7Days: number;
  assessmentsPassedLast7Days: number;
  streakDays: number;
  activeDaysLast7Days: number;
}

export interface DashboardSubscription {
  courseId: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  expiresAt: string | null;
  availableForLearning: boolean;
  academic?: {
    grade: string | null;
    academicYear: string | null;
    term: number | null;
    courseKind: string | null;
    teachingMonth: string | null;
  };
  state: 'ACTIVE' | 'EXPIRED';
  percentComplete: number;
  totalLessons: number;
  completedLessons: number;
  lastLessonId: string | null;
  lastAccessedAt: string | null;
  remainingDurationSeconds: number | null;
  requiredAssessmentsTotal: number;
  requiredAssessmentsPassed: number;
  pendingReviewAssessments: number;
  needsRetryAssessments: number;
  nextAction: DashboardNextAction | null;
}

export interface UpcomingPackageSlot {
  purchaseId: string;
  position: number;
  packageId: string;
  packageTitleAr: string;
  packageTitleEn: string;
  teachingMonth: string | null;
  subject: { nameAr: string | null; nameEn: string | null };
  teacher: { nameAr: string | null; nameEn: string | null };
  endsAt: string;
}

export interface DashboardPayload {
  active: DashboardSubscription[];
  expired: DashboardSubscription[];
  upcomingPackageSlots: UpcomingPackageSlot[];
  walletBalancePiastres: number | null;
  studySummary: DashboardStudySummary;
}

export interface CourseLessonSummaryInput {
  id: string;
  titleAr: string;
  titleEn: string;
  sectionPosition: number;
  lessonPosition: number;
  playable: boolean;
  durationSeconds: number | null;
  requiredAssessmentIds: readonly string[];
}

export interface CourseProgressRowInput {
  lessonId: string;
  positionSeconds: number;
  completedAt: Date | null;
  lastAccessedAt: Date;
}

export type { EntitlementDecision };
