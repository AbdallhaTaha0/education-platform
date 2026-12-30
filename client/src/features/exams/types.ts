export type ExamQuestionType =
  | 'SINGLE_CHOICE'
  | 'TRUE_FALSE'
  | 'MULTI_SELECT'
  | 'SHORT_ANSWER'
  | 'ORDERING'
  | 'MATCHING'
  | 'ESSAY';

export type ExamCodeLanguage =
  | 'javascript'
  | 'python'
  | 'html'
  | 'css'
  | 'sql'
  | 'pseudocode'
  | 'text';

export type ExamPhase = 'UPCOMING' | 'LIVE' | 'ENDED';
export type ExamAccessMode = 'OPEN_FOR_GRADE' | 'LINKED_COURSES' | 'LINKED_PACKAGES' | 'HYBRID';
export type ExamPricingMode = 'FREE' | 'PAID';
export type ExamResultReleaseMode = 'IMMEDIATE' | 'AFTER_END' | 'SCHEDULED';

export interface ExamImageRef {
  storageKey: string;
  filename: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  size: number;
}

export interface ExamCodeSnippet {
  language: ExamCodeLanguage;
  code: string;
}

export interface ExamChoice {
  id: string;
  textAr: string;
  textEn: string;
}

export interface ExamOrderingItem {
  id: string;
  textAr: string;
  textEn: string;
  isCode?: boolean;
}

export interface ExamMatchingPair {
  id: string;
  leftAr: string;
  leftEn: string;
  rightAr: string;
  rightEn: string;
}

export interface PublicMatchingSideItem {
  id: string;
  textAr: string;
  textEn: string;
}

export interface AdminExamQuestion {
  id: string;
  type: ExamQuestionType;
  titleAr: string;
  titleEn: string;
  points: number;
  passageAr?: string;
  passageEn?: string;
  codeSnippet?: ExamCodeSnippet;
  image?: ExamImageRef;
  explanationAr?: string;
  explanationEn?: string;
  choices?: ExamChoice[];
  correctChoiceId?: string;
  correctChoiceIds?: string[];
  correctBool?: boolean;
  acceptedAnswers?: string[];
  caseSensitive?: boolean;
  trimWhitespace?: boolean;
  normalizeArabicDigits?: boolean;
  items?: ExamOrderingItem[];
  correctOrder?: string[];
  pairs?: ExamMatchingPair[];
  partialCredit?: boolean;
  modelAnswer?: string;
}

export interface PublicExamQuestion {
  id: string;
  type: ExamQuestionType;
  titleAr: string;
  titleEn: string;
  points: number;
  passageAr?: string;
  passageEn?: string;
  codeSnippet?: ExamCodeSnippet;
  image?: ExamImageRef;
  choices?: ExamChoice[];
  items?: ExamOrderingItem[];
  leftItems?: PublicMatchingSideItem[];
  rightItems?: PublicMatchingSideItem[];
  partialCredit?: boolean;
  caseSensitive?: boolean;
}

export interface ExamAnswer {
  questionId: string;
  choiceId?: string;
  boolValue?: boolean | null;
  choiceIds?: string[];
  text?: string;
  orderedIds?: string[];
  matches?: Record<string, string>;
  image?: ExamImageRef;
}

export interface QuestionGradeResult {
  questionId: string;
  type: ExamQuestionType;
  maxPoints: number;
  earnedPoints: number | null;
  correct: boolean;
  pendingReview?: boolean;
  correctAnswer?: unknown;
  explanationAr?: string;
  explanationEn?: string;
  feedbackAr?: string;
  feedbackEn?: string;
}

export interface ExamGradeResult {
  totalPoints: number;
  earnedPoints: number;
  scorePercent: number;
  passed: boolean;
  hasPendingEssay: boolean;
  questions: QuestionGradeResult[];
}

export interface ExamNamedRef {
  id: string;
  slug?: string;
  nameAr?: string;
  nameEn?: string;
  titleAr?: string;
  titleEn?: string;
}

export interface PublicExam {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  instructionsAr: string;
  instructionsEn: string;
  coverUrl: string | null;
  subject: { id: string; slug: string; nameAr: string; nameEn: string } | null;
  teacher: { id: string; slug: string; nameAr: string; nameEn: string } | null;
  grade: string | null;
  term: number | null;
  academicYear: string | null;
  requireGradeMatch: boolean;
  status: string;
  phase: ExamPhase;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  maxAttempts: number;
  passingScorePercent: number;
  shuffleQuestions: boolean;
  shuffleChoices: boolean;
  resultReleaseMode: ExamResultReleaseMode;
  resultsReleaseAt: string | null;
  resultsReleased: boolean;
  showCorrectAnswers: boolean;
  showExplanations: boolean;
  leaderboardPublic: boolean;
  leaderboardLimit: number;
  accessMode: ExamAccessMode;
  pricingMode: ExamPricingMode;
  pricePiastres: number;
  version: number;
  questionCount: number;
  totalPoints: number;
  hasEssay: boolean;
  questionTypes: ExamQuestionType[];
  linkedCourses: Array<{ id: string; slug: string; titleAr: string; titleEn: string }>;
  linkedPackages: Array<{ id: string; titleAr: string; titleEn: string }>;
  publishedAt: string | null;
  updatedAt: string;
}

export interface ExamAccessEvaluation {
  eligible: boolean;
  reason:
    | 'ELIGIBLE'
    | 'ACCOUNT_DISABLED'
    | 'FORBIDDEN'
    | 'GRADE_REQUIRED'
    | 'GRADE_MISMATCH'
    | 'COURSE_SUBSCRIPTION_REQUIRED'
    | 'PACKAGE_SUBSCRIPTION_REQUIRED'
    | 'PAYMENT_REQUIRED';
  unlockedVia: 'FREE' | 'SUBSCRIPTION' | 'ENTITLEMENT' | null;
  studentGrade: string | null;
  requiredGrade: string | null;
  hasLinkedSubscription: boolean;
  hasEntitlement: boolean;
}

export interface ExamAttemptSummary {
  id: string;
  attemptNumber: number;
  state: 'IN_PROGRESS' | 'PENDING_REVIEW' | 'GRADED';
  startedAt: string;
  effectiveDeadlineAt: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  timeSpentSeconds: number | null;
  resultsVisible: boolean;
  earnedPoints: number | null;
  totalPoints: number;
  scorePercent: number | null;
  passed: boolean | null;
  result: ExamGradeResult | null;
}

export interface LeaderboardEntry {
  rank: number;
  displayName: string;
  governorate: string | null;
  scorePercent: number;
  earnedPoints: number;
  totalPoints: number;
  timeSpentSeconds: number;
  submittedAt: string | null;
  attemptId?: string;
  studentId?: string;
  studentEmail?: string;
  autoSubmitted?: boolean;
  tabSwitchCount?: number;
}

export interface ExamLeaderboard {
  examId: string;
  titleAr: string;
  titleEn: string;
  grade: string | null;
  subject: { id: string; slug: string; nameAr: string; nameEn: string } | null;
  leaderboardPublic: boolean;
  leaderboardLimit: number;
  totalRanked: number;
  entries: LeaderboardEntry[];
  myRank: LeaderboardEntry | null;
}

export interface PublicExamDetail extends PublicExam {
  serverNow: string;
  studentStatus: {
    access: ExamAccessEvaluation;
    activeAttemptId: string | null;
    attemptsCount: number;
    remainingAttempts: number;
    attempts: ExamAttemptSummary[];
  } | null;
  leaderboard: ExamLeaderboard | null;
}

export interface ExamAttemptPayload {
  id: string;
  examId: string;
  examSlug: string;
  examTitleAr: string;
  examTitleEn: string;
  instructionsAr: string;
  instructionsEn: string;
  attemptNumber: number;
  state: 'IN_PROGRESS' | 'PENDING_REVIEW' | 'GRADED';
  startedAt: string;
  effectiveDeadlineAt: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  timeSpentSeconds: number | null;
  tabSwitchCount: number;
  draftRevision: number;
  serverNow: string;
  content: { questions: PublicExamQuestion[] };
  answers: ExamAnswer[];
  totalPoints: number;
  resultsVisible: boolean;
  earnedPoints: number | null;
  scorePercent: number | null;
  passed: boolean | null;
  result: ExamGradeResult | null;
}

export interface AdminExamListItem extends PublicExam {
  attemptCount: number;
  entitlementCount: number;
  pendingReviewCount: number;
}

export interface AdminExamDetail extends PublicExam {
  content: { questions: AdminExamQuestion[] };
  attemptCount: number;
  entitlementCount: number;
}

export interface AdminExamAttemptRow {
  id: string;
  attemptNumber: number;
  state: 'IN_PROGRESS' | 'PENDING_REVIEW' | 'GRADED';
  startedAt: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  timeSpentSeconds: number | null;
  tabSwitchCount: number;
  earnedPoints: number | null;
  totalPoints: number;
  scorePercent: number | null;
  passed: boolean | null;
  reviewedAt: string | null;
  student: {
    id: string;
    displayName: string;
    email: string;
    governorate: string | null;
    schoolYear: string | null;
  };
}

export interface AdminExamAttemptDetail {
  id: string;
  examId: string;
  examTitleAr: string;
  examTitleEn: string;
  attemptNumber: number;
  state: 'IN_PROGRESS' | 'PENDING_REVIEW' | 'GRADED';
  startedAt: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  timeSpentSeconds: number | null;
  tabSwitchCount: number;
  earnedPoints: number | null;
  totalPoints: number;
  scorePercent: number | null;
  passed: boolean | null;
  student: {
    id: string;
    displayName: string;
    email: string;
    governorate: string | null;
    schoolYear: string | null;
  };
  content: { questions: AdminExamQuestion[] };
  answers: ExamAnswer[];
  result: ExamGradeResult | null;
}

export function isExamAnswerProvided(q: PublicExamQuestion, a: ExamAnswer | undefined): boolean {
  if (!a) return false;
  switch (q.type) {
    case 'SINGLE_CHOICE':
      return Boolean(a.choiceId);
    case 'TRUE_FALSE':
      return typeof a.boolValue === 'boolean';
    case 'MULTI_SELECT':
      return Boolean(a.choiceIds && a.choiceIds.length > 0);
    case 'SHORT_ANSWER':
      return Boolean(a.text && a.text.trim().length > 0);
    case 'ORDERING':
      return Boolean(a.orderedIds && a.orderedIds.length === (q.items?.length ?? 0));
    case 'MATCHING':
      return Boolean(
        a.matches &&
          Object.keys(a.matches).length === (q.leftItems?.length ?? 0),
      );
    case 'ESSAY':
      return Boolean((a.text && a.text.trim().length > 0) || a.image);
  }
}

export function formatDurationSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
}
