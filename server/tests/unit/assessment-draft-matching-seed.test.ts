import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';

vi.mock('../../src/modules/learning/access/service.js', () => ({
  resolveCourse: vi.fn(async () => ({})),
}));
vi.mock('../../src/modules/assessments/progression.js', () => ({
  assertLessonUnlocked: vi.fn(async () => undefined),
}));

import { assessmentRouters } from '../../src/modules/assessments/routes.js';
import { matchingRightToken } from '../../src/modules/assessments/contracts.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { InMemoryCache } from '../../src/infra/redis.js';
import { csrfDigest, issueCsrfToken } from '../../src/modules/identity/csrf.js';
import { signAccessToken } from '../../src/modules/identity/tokens.js';
import { LocalAsyncMutex, setLockProvider } from '../../src/infra/locks-do.js';

setLockProvider(new LocalAsyncMutex());

const STUDENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ASSESSMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const CSRF = issueCsrfToken();
const CSRF_HASH = csrfDigest(CSRF);
const SECRET = 's'.repeat(40);
const ORIGIN = 'http://localhost:8080';

const CONTENT = {
  titleAr: 'اختبار توصيل',
  titleEn: 'Matching quiz',
  instructionsAr: 'صل',
  instructionsEn: 'Match',
  questions: [
    {
      id: 'q6',
      type: 'MATCHING',
      titleAr: 'وصّل',
      titleEn: 'Match',
      pairs: [
        { id: 'p1', leftAr: 'HTML', leftEn: 'HTML', rightAr: 'الهيكل', rightEn: 'Structure' },
        { id: 'p2', leftAr: 'CSS', leftEn: 'CSS', rightAr: 'التنسيق', rightEn: 'Styling' },
      ],
    },
  ],
};

function makeApp() {
  const versionRow = { assessmentId: ASSESSMENT_ID, version: 1, content: CONTENT };
  const prisma = {
    user: {
      findUnique: vi.fn(async () => ({
        id: STUDENT_ID,
        role: 'STUDENT',
        disabledAt: null,
        mustChangePassword: false,
        legalConsentAt: new Date(),
      })),
    },
    authSession: {
      findUnique: vi.fn(async () => ({
        id: SESSION_ID,
        userId: STUDENT_ID,
        csrfHash: CSRF_HASH,
        revokedAt: null,
        absoluteExpiresAt: new Date(Date.now() + 86_400_000),
        user: { id: STUDENT_ID, role: 'STUDENT', disabledAt: null, mustChangePassword: false, legalConsentAt: new Date() },
      })),
    },
    assessment: {
      findUnique: vi.fn(async () => ({
        id: ASSESSMENT_ID,
        status: 'PUBLISHED',
        version: 1,
        lessonId: 'lesson-1',
        lesson: { id: 'lesson-1', section: { courseId: 'course-1' } },
      })),
    },
    assessmentVersion: {
      findUniqueOrThrow: vi.fn(async () => versionRow),
      findUnique: vi.fn(async () => versionRow),
    },
    assessmentDraft: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'draft-1', revision: 1, ...data })),
      update: vi.fn(async () => ({ id: 'draft-1', revision: 2 })),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  } as unknown as PrismaClient;

  const app = express();
  app.use(express.json());
  const auth = { secret: SECRET, issuer: 'fayq-test', audience: 'fayq-test', allowedOrigins: [ORIGIN] };
  app.set('identity', { prisma, redis: new InMemoryCache(), auth });
  const { studentRouter } = assessmentRouters(prisma, () => Date.now(), null);
  app.use('/assessments', studentRouter);
  app.use(errorHandler);

  const { token } = signAccessToken({ sub: STUDENT_ID, role: 'STUDENT', sid: SESSION_ID }, auth);
  const headers = { origin: ORIGIN, 'x-csrf-token': CSRF, cookie: `edu_access=${token}; edu_csrf=${CSRF}` };
  return { app, headers };
}

describe('assessment draft autosave with MATCHING tokens (QA regression)', () => {
  it('accepts a draft whose matching tokens were minted with the student seed', async () => {
    const { app, headers } = makeApp();
    const seed = `${STUDENT_ID}:${ASSESSMENT_ID}:1`;
    const matches = {
      p1: matchingRightToken(`${seed}:q6`, 'p1'),
      p2: matchingRightToken(`${seed}:q6`, 'p2'),
    };
    const res = await request(app)
      .put(`/assessments/${ASSESSMENT_ID}/draft`)
      .set(headers)
      .send({ version: 1, revision: 0, content: [{ questionId: 'q6', matches }] });
    expect(res.status).toBe(200);
  });
});
