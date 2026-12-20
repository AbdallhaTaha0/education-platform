/** Frontend-safe learning models (M5). Mirrors the server contract. */

export type SubscriptionState = 'ACTIVE' | 'EXPIRED';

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
  availableForLearning?: boolean;
  academic?: import('../../academic/model').Academic;
  state: SubscriptionState;
  percentComplete: number;
  totalLessons: number;
  completedLessons: number;
  lastLessonId: string | null;
  lastAccessedAt: string | null;
  remainingDurationSeconds?: number | null;
  requiredAssessmentsTotal?: number;
  requiredAssessmentsPassed?: number;
  pendingReviewAssessments?: number;
  needsRetryAssessments?: number;
  nextAction?: DashboardNextAction | null;
}

export interface UpcomingPackageSlot {
  purchaseId: string;
  position: number;
  packageId: string;
  packageTitleAr: string;
  packageTitleEn: string;
  teachingMonth: string | null;
  subject?: { nameAr: string | null; nameEn: string | null } | null;
  teacher?: { nameAr: string | null; nameEn: string | null } | null;
  endsAt: string;
}

export interface DashboardPayload {
  active: DashboardSubscription[];
  expired: DashboardSubscription[];
  walletBalancePiastres: number | null;
  studySummary?: DashboardStudySummary;
  upcomingPackageSlots?: UpcomingPackageSlot[];
}

export interface LearningCourse {
  courseId: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  expiresAt: string | null;
  entitled: boolean;
  status: string;
}

export interface OutlineLesson {
  lessonId: string;
  titleAr: string;
  titleEn: string;
  position: number;
  playable: boolean;
  locked?: boolean;
  blockingAssessmentIds?: string[];
  completed: boolean;
  resumePositionSeconds: number;
  /** Actual processed-video duration; null when unknown, absent on legacy payloads. */
  durationSeconds?: number | null;
}

export interface OutlineSection {
  sectionId: string;
  titleAr: string;
  titleEn: string;
  position: number;
  lessons: OutlineLesson[];
}

export interface OutlinePayload {
  course: LearningCourse;
  sections: OutlineSection[];
}

/** Only what the player needs. The token never leaves component memory. */
export interface PlaybackGrant {
  referenceId: string;
  playbackSessionId: string;
  playbackToken: string;
  tokenExpiresAt: string;
  sessionExpiresAt: string;
  manifestUrl: string;
  licenseUrl: string;
  drmProvider: string;
  watermark: {
    type: string;
    maskedIdentity: string;
    positions: Array<{ x: number; y: number }>;
    expiresAt: string | null;
  } | null;
  resumePositionSeconds: number;
}

export interface LessonProgressState {
  lessonId: string;
  positionSeconds: number;
  durationSeconds: number | null;
  completed: boolean;
}

/**
 * Result of ending a playback session. `closure` says whether the DRM confirmed
 * the closure immediately or the platform will retry it in the background; the
 * viewer-facing state is ended either way.
 */
export interface OwnSession {
  referenceId: string;
  courseSlug: string;
  courseTitleAr: string;
  courseTitleEn: string;
  lessonId: string;
  lessonTitleAr: string;
  lessonTitleEn: string;
  status: string;
  terminationStatus: string | null;
  pendingEndReason: string | null;
  createdAt: string;
  tokenExpiresAt: string;
  sessionExpiresAt: string;
  endedAt: string | null;
}

export interface DeviceEntry {
  reference: string;
  status: string;
  createdAt: string;
  lastSeenAt: string;
  activePlayback: boolean;
  releasable: boolean;
}

export interface DeviceInspection {
  studentId: string;
  maxDevices: number;
  activeCount: number | null;
  freeSlots: number | null;
  truncated: boolean;
  unavailable: boolean;
  devices: DeviceEntry[];
}

export interface DeviceRelease {
  released: boolean;
  auditPending: boolean;
}

export type PlaybackClosure = 'CONFIRMED' | 'QUEUED' | 'NOOP';

export interface PlaybackEnd {
  ended: boolean;
  closure: PlaybackClosure;
}

/**
 * Result of a platform-mediated renewal. Only the transient credential and its
 * expiries cross the wire; the external session id and media URLs are unchanged.
 */
export interface PlaybackRenewal {
  renewed: true;
  playbackToken: string;
  tokenExpiresAt: string;
  sessionExpiresAt: string;
  /** Rotated short-lived object URL for the no-DRM progressive player. */
  manifestUrl?: string;
}

export type PlayerPhase =
  | 'idle'
  | 'requesting'
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'error'
  | 'expired';

export interface PlayerState {
  phase: PlayerPhase;
  grant: PlaybackGrant | null;
  errorCode: string | null;
  message: string | null;
}

export const LEARNING_ERROR_KEYS = [
  'SUBSCRIPTION_REQUIRED',
  'SUBSCRIPTION_EXPIRED',
  'LESSON_NOT_FOUND',
  'MEDIA_NOT_READY',
  'PLAYBACK_UNAVAILABLE',
  'PLAYBACK_SESSION_EXPIRED',
  'DRM_DEPENDENCY_FAILED',
  'DRM_UNCONFIGURED',
  'FORBIDDEN',
  'VALIDATION_ERROR',
] as const;

export type LearningErrorKey = (typeof LEARNING_ERROR_KEYS)[number];
