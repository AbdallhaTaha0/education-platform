import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { lessonLocks } from '../../src/modules/assessments/progression.js';
import { ApiError } from '../../src/modules/identity/errors.js';
import { answers, content, publicContent } from '../../src/modules/assessments/contracts.js';
import {
  availableWithoutIde,
  choiceOnly,
  hasEssay,
} from '../../src/modules/assessments/availability.js';
import {
  essayStoragePrefix,
  validateEssayImage,
} from '../../src/modules/assessments/essay-image.js';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const ASSESSMENT_ID = '22222222-2222-4222-8222-222222222222';
const IMAGE_ID = '33333333-3333-4333-8333-333333333333';

function sampleEssayContent() {
  return content({
    titleAr: 'واجب مقالي',
    titleEn: 'Written assignment',
    instructionsAr: 'اكتب الحل أو صوّره وارفعه.',
    instructionsEn: 'Write your answer or upload a photo of your solution.',
    questions: [
      {
        id: 'q1',
        type: 'ESSAY',
        titleAr: 'اشرح الفرق بين المتغير والثابت.',
        titleEn: 'Explain the difference between a variable and a constant.',
      },
    ],
  });
}

describe('essay assessment contracts and availability', () => {
  it('accepts ESSAY questions and marks them available without coding IDE', () => {
    const parsed = sampleEssayContent();
    expect(parsed.questions[0]?.type).toBe('ESSAY');
    expect(hasEssay(parsed)).toBe(true);
    expect(choiceOnly(parsed)).toBe(false);
    expect(availableWithoutIde(parsed)).toBe(true);
    const pub = publicContent(parsed);
    expect(pub.questions[0]?.starter).toBeUndefined();
  });

  it('validates essay answers with text, photo, or both and enforces storage prefix', () => {
    const parsed = sampleEssayContent();
    const prefix = essayStoragePrefix(STUDENT_ID, ASSESSMENT_ID);
    const validImage = {
      storageKey: `${prefix}${IMAGE_ID}.jpg`,
      filename: 'solution.jpg',
      mime: 'image/jpeg' as const,
      size: 1024,
    };

    // Text-only allowed
    expect(answers([{ questionId: 'q1', text: '  My answer  ' }], parsed, false, prefix)).toEqual([
      { questionId: 'q1', text: 'My answer' },
    ]);

    // Image-only allowed
    expect(answers([{ questionId: 'q1', image: validImage }], parsed, false, prefix)).toEqual([
      { questionId: 'q1', image: validImage },
    ]);

    // Empty allowed in draft, rejected on submit
    expect(answers([{ questionId: 'q1', text: '' }], parsed, true, prefix)).toEqual([
      { questionId: 'q1' },
    ]);
    expect(() => answers([{ questionId: 'q1', text: '   ' }], parsed, false, prefix)).toThrow(ApiError);

    // Cross-student storageKey rejected
    const foreignKey = `essay-answers/99999999-9999-4999-8999-999999999999/${ASSESSMENT_ID}/${IMAGE_ID}.jpg`;
    expect(() =>
      answers([{ questionId: 'q1', image: { ...validImage, storageKey: foreignKey } }], parsed, false, prefix),
    ).toThrow(ApiError);
  });
});

describe('essay solution image validation', () => {
  it('accepts valid JPEG, PNG, and WebP images and rejects spoofed/truncated payloads', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const validatedJpeg = validateEssayImage('homework.jpg', 'image/jpeg', jpeg.toString('base64'));
    expect(validatedJpeg.ext).toBe('jpg');
    expect(validatedJpeg.mime).toBe('image/jpeg');

    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(4),
      Buffer.from('IHDR'),
      Buffer.alloc(13),
      Buffer.from('IEND'),
    ]);
    const validatedPng = validateEssayImage('page.png', 'image/png', png.toString('base64'));
    expect(validatedPng.ext).toBe('png');

    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]);
    const validatedWebp = validateEssayImage('note.webp', 'image/webp', webp.toString('base64'));
    expect(validatedWebp.ext).toBe('webp');

    // Extension/MIME mismatch
    expect(() => validateEssayImage('fake.jpg', 'image/png', jpeg.toString('base64'))).toThrow(ApiError);
    // Not a JPEG
    expect(() => validateEssayImage('bad.jpg', 'image/jpeg', Buffer.from('hello').toString('base64'))).toThrow(ApiError);
  });
});

describe('required essay progression locking', () => {
  it('locks subsequent lessons before submit and unlocks immediately when PENDING_REVIEW is submitted', async () => {
    const prev = process.env.CODING_IDE_ENABLED;
    process.env.CODING_IDE_ENABLED = 'false';
    try {
      const makeDb = (pendingSubmissions: Array<{ assessmentId: string }>) =>
        ({
          courseSection: {
            findMany: vi.fn().mockResolvedValue([
              {
                lessons: [
                  { id: 'lesson-1', assessments: [{ id: ASSESSMENT_ID, version: 1 }] },
                  { id: 'lesson-2', assessments: [] },
                ],
              },
            ]),
          },
          assessmentPass: { findMany: vi.fn().mockResolvedValue([]) },
          assessmentSubmission: { findMany: vi.fn().mockResolvedValue(pendingSubmissions) },
          preservedLessonUnlock: { findMany: vi.fn().mockResolvedValue([]) },
          assessmentVersion: {
            findMany: vi.fn().mockResolvedValue([{ assessmentId: ASSESSMENT_ID, content: sampleEssayContent() }]),
          },
        }) as unknown as PrismaClient;

      const beforeSubmit = await lessonLocks(makeDb([]), STUDENT_ID, 'course-1');
      expect(beforeSubmit.get('lesson-1')).toEqual([]);
      expect(beforeSubmit.get('lesson-2')).toEqual([ASSESSMENT_ID]);

      const afterSubmit = await lessonLocks(makeDb([{ assessmentId: ASSESSMENT_ID }]), STUDENT_ID, 'course-1');
      expect(afterSubmit.get('lesson-1')).toEqual([]);
      expect(afterSubmit.get('lesson-2')).toEqual([]);
    } finally {
      if (prev === undefined) delete process.env.CODING_IDE_ENABLED;
      else process.env.CODING_IDE_ENABLED = prev;
    }
  });
});
