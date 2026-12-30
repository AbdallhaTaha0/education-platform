import { apiFetch } from '../../auth';
import type {
  AdminExamAttemptDetail,
  AdminExamAttemptRow,
  AdminExamDetail,
  AdminExamListItem,
  AdminExamQuestion,
  ExamAnswer,
  ExamAttemptPayload,
  ExamGradeResult,
  ExamImageRef,
  ExamLeaderboard,
  PublicExam,
  PublicExamDetail,
} from './types';

async function readData<T>(
  path: string,
  init?: { method?: string; body?: Record<string, unknown>; retryOnAuth?: boolean },
): Promise<T> {
  const res = await apiFetch<{ data: T }>(path, {
    retryOnAuth: init?.retryOnAuth ?? true,
    ...(init?.method ? { method: init.method } : {}),
    ...(init?.body ? { body: init.body } : {}),
  });
  return res.data;
}

export async function listPublicExams(): Promise<PublicExam[]> {
  const data = await readData<{ exams: PublicExam[] }>('/catalog/exams', {
    retryOnAuth: false,
  });
  return data.exams;
}

export async function getPublicExamDetail(slug: string): Promise<PublicExamDetail> {
  const data = await readData<{ exam: PublicExamDetail }>(
    `/catalog/exams/${encodeURIComponent(slug)}`,
    { retryOnAuth: false },
  );
  return data.exam;
}

export async function purchaseExam(
  examId: string,
  payload: { idempotencyKey: string; couponCode?: string },
): Promise<{ duplicate: boolean; discountPiastres?: number }> {
  return readData(`/exams/${encodeURIComponent(examId)}/purchase`, {
    method: 'POST',
    body: { ...payload },
  });
}

export async function startExam(examId: string): Promise<ExamAttemptPayload> {
  const data = await readData<{ attempt: ExamAttemptPayload }>(
    `/exams/${encodeURIComponent(examId)}/start`,
    {
      method: 'POST',
      body: {},
    },
  );
  return data.attempt;
}

export async function fetchExamAttempt(
  examId: string,
  attemptId: string,
): Promise<ExamAttemptPayload> {
  const data = await readData<{ attempt: ExamAttemptPayload }>(
    `/exams/${encodeURIComponent(examId)}/attempts/${encodeURIComponent(attemptId)}`,
  );
  return data.attempt;
}

export async function saveExamAttemptDraft(
  examId: string,
  attemptId: string,
  answers: ExamAnswer[],
  tabSwitchCount: number,
): Promise<{ draftRevision: number; tabSwitchCount: number; savedAt: string }> {
  return readData(
    `/exams/${encodeURIComponent(examId)}/attempts/${encodeURIComponent(attemptId)}/draft`,
    {
      method: 'PUT',
      body: { answers, tabSwitchCount },
    },
  );
}

export async function submitExamAttempt(
  examId: string,
  attemptId: string,
  payload: {
    answers: ExamAnswer[];
    tabSwitchCount: number;
    autoSubmit?: boolean;
    idempotencyKey?: string;
  },
): Promise<{
  id: string;
  state: 'PENDING_REVIEW' | 'GRADED';
  autoSubmitted: boolean;
  resultsVisible: boolean;
  earnedPoints: number | null;
  totalPoints: number;
  scorePercent: number | null;
  passed: boolean | null;
  result: ExamGradeResult | null;
}> {
  return readData(
    `/exams/${encodeURIComponent(examId)}/attempts/${encodeURIComponent(attemptId)}/submit`,
    {
      method: 'POST',
      body: { ...payload },
    },
  );
}

export async function uploadExamEssayPhoto(
  examId: string,
  payload: { filename: string; mime: string; base64: string },
): Promise<ExamImageRef> {
  return readData(`/exams/${encodeURIComponent(examId)}/essay-image`, {
    method: 'POST',
    body: { ...payload },
  });
}

// ---- Admin API ----

export async function adminListExams(): Promise<AdminExamListItem[]> {
  const data = await readData<{ exams: AdminExamListItem[] }>('/admin/exams');
  return data.exams;
}

export async function adminGetExam(id: string): Promise<AdminExamDetail> {
  const data = await readData<{ exam: AdminExamDetail }>(
    `/admin/exams/${encodeURIComponent(id)}`,
  );
  return data.exam;
}

export async function adminSaveExam(
  id: string | null,
  payload: Record<string, unknown>,
): Promise<AdminExamDetail> {
  const url = id ? `/admin/exams/${encodeURIComponent(id)}` : '/admin/exams';
  const data = await readData<{ exam: AdminExamDetail }>(url, {
    method: id ? 'PUT' : 'POST',
    body: payload,
  });
  return data.exam;
}

export async function adminDeleteExam(id: string): Promise<void> {
  await readData(`/admin/exams/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function adminPublishExam(id: string): Promise<AdminExamDetail> {
  const data = await readData<{ exam: AdminExamDetail }>(
    `/admin/exams/${encodeURIComponent(id)}/publish`,
    { method: 'POST', body: {} },
  );
  return data.exam;
}

export async function adminArchiveExam(id: string): Promise<AdminExamDetail> {
  const data = await readData<{ exam: AdminExamDetail }>(
    `/admin/exams/${encodeURIComponent(id)}/archive`,
    { method: 'POST', body: {} },
  );
  return data.exam;
}

export async function adminToggleExamLeaderboard(
  id: string,
  payload: { leaderboardPublic: boolean; leaderboardLimit?: number },
): Promise<AdminExamDetail> {
  const data = await readData<{ exam: AdminExamDetail }>(
    `/admin/exams/${encodeURIComponent(id)}/leaderboard`,
    {
      method: 'PATCH',
      body: { ...payload },
    },
  );
  return data.exam;
}

export async function adminImportExamJson(
  raw: Record<string, unknown>,
): Promise<{ content: { questions: AdminExamQuestion[] }; questionCount: number }> {
  return readData('/admin/exams/import-json', {
    method: 'POST',
    body: raw,
  });
}

export async function adminUploadExamQuestionImage(
  examId: string,
  payload: { filename: string; mime: string; base64: string },
): Promise<ExamImageRef> {
  return readData(`/admin/exams/${encodeURIComponent(examId)}/question-image`, {
    method: 'POST',
    body: { ...payload },
  });
}

export async function adminGetExamLeaderboard(examId: string): Promise<ExamLeaderboard> {
  const data = await readData<{ leaderboard: ExamLeaderboard }>(
    `/admin/exams/${encodeURIComponent(examId)}/leaderboard`,
  );
  return data.leaderboard;
}

export async function adminListExamAttempts(
  examId: string,
  state?: string,
): Promise<{
  summary: {
    totalAttempts: number;
    gradedCount: number;
    pendingReviewCount: number;
    inProgressCount: number;
    autoSubmittedCount: number;
    averageScorePercent: number | null;
    passRatePercent: number | null;
  };
  attempts: AdminExamAttemptRow[];
}> {
  const qs = state ? `?state=${encodeURIComponent(state)}` : '';
  return readData(`/admin/exams/${encodeURIComponent(examId)}/attempts${qs}`);
}

export async function adminGetExamAttemptDetail(
  examId: string,
  attemptId: string,
): Promise<AdminExamAttemptDetail> {
  const data = await readData<{ attempt: AdminExamAttemptDetail }>(
    `/admin/exams/${encodeURIComponent(examId)}/attempts/${encodeURIComponent(attemptId)}`,
  );
  return data.attempt;
}

export async function adminReviewExamAttempt(
  examId: string,
  attemptId: string,
  reviews: Array<{
    questionId: string;
    earnedPoints: number;
    feedbackAr?: string;
    feedbackEn?: string;
  }>,
): Promise<AdminExamAttemptDetail> {
  const data = await readData<{ attempt: AdminExamAttemptDetail }>(
    `/admin/exams/${encodeURIComponent(examId)}/attempts/${encodeURIComponent(attemptId)}/review`,
    {
      method: 'POST',
      body: { reviews },
    },
  );
  return data.attempt;
}
