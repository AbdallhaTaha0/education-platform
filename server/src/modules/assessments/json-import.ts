import { ApiError } from '../identity/errors.js';
import { content, MAX_QUESTIONS, type Content, type Question } from './contracts.js';

export interface ImportedAssessment {
  kind: 'QUIZ' | 'ASSIGNMENT';
  required: boolean;
  content: Content;
}

const CHOICE_IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

function fail(message: string): never {
  throw new ApiError(400, 'VALIDATION_ERROR', message);
}

function asRecord(v: unknown, label: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(`${label} must be a JSON object.`);
  return v as Record<string, unknown>;
}

function trimmedText(v: unknown, label: string, max: number): string {
  if (typeof v !== 'string' || !v.trim()) fail(`${label} is required.`);
  const out = v.trim();
  if (out.length > max) fail(`${label} exceeds ${max} characters.`);
  return out;
}

function optionalText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}

function sanitizeId(raw: unknown, fallbackIndex: number, used: Set<string>): string {
  const cleaned =
    typeof raw === 'string'
      ? raw
          .trim()
          .replace(/[^A-Za-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 90)
      : '';
  const base = cleaned || `q-${fallbackIndex + 1}`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base.slice(0, 90)}-${suffix++}`;
  }
  used.add(candidate);
  return candidate;
}

function buildModelAnswer(rawAnswer: unknown, explanationAr: unknown): string | undefined {
  const parts: string[] = [];
  if (typeof rawAnswer === 'string' && rawAnswer.trim()) parts.push(rawAnswer.trim());
  if (typeof explanationAr === 'string' && explanationAr.trim()) {
    const exp = explanationAr.trim();
    if (!parts.includes(exp)) parts.push(exp);
  }
  if (!parts.length) return undefined;
  return parts.join('\n').slice(0, 4000);
}

function buildMcqQuestion(
  id: string,
  titleAr: string,
  titleEn: string,
  rawOptions: unknown,
  correctAnswer: unknown,
  ctx: string,
): Question {
  if (!Array.isArray(rawOptions) || rawOptions.length < 2 || rawOptions.length > 8) {
    fail(`${ctx}: options must contain between 2 and 8 choices.`);
  }
  const choices = rawOptions.map((opt, idx) => {
    const textAr = trimmedText(opt, `${ctx} option ${idx + 1}`, 2000);
    return { id: CHOICE_IDS[idx]!, textAr, textEn: textAr };
  });
  if (
    typeof correctAnswer !== 'number' ||
    !Number.isInteger(correctAnswer) ||
    correctAnswer < 0 ||
    correctAnswer >= choices.length
  ) {
    fail(`${ctx}: correctAnswer must be an integer option index (0..${choices.length - 1}).`);
  }
  return {
    id,
    type: 'CHOICE',
    titleAr,
    titleEn,
    choices,
    correctChoiceId: choices[correctAnswer]!.id,
  };
}

function buildTrueFalseQuestion(
  id: string,
  titleAr: string,
  titleEn: string,
  correctAnswer: unknown,
  ctx: string,
): Question {
  if (typeof correctAnswer !== 'boolean') {
    fail(`${ctx}: true_false correctAnswer must be true or false.`);
  }
  return {
    id,
    type: 'CHOICE',
    titleAr,
    titleEn,
    choices: [
      { id: 'true', textAr: 'صح', textEn: 'True' },
      { id: 'false', textAr: 'خطأ', textEn: 'False' },
    ],
    correctChoiceId: correctAnswer ? 'true' : 'false',
  };
}

function mapFlatQuestion(entry: unknown, index: number, usedIds: Set<string>): Question {
  const ctx = `Question #${index + 1}`;
  const q = asRecord(entry, ctx);
  const id = sanitizeId(q.id, index, usedIds);
  const titleAr = trimmedText(q.promptAr ?? q.titleAr, `${ctx} promptAr`, 2000);
  const titleEn = optionalText(q.promptEn ?? q.titleEn, 2000) || titleAr;
  const type = typeof q.type === 'string' ? q.type.trim().toLowerCase() : '';

  if (type === 'mcq' || (!type && Array.isArray(q.options))) {
    return buildMcqQuestion(id, titleAr, titleEn, q.options, q.correctAnswer, ctx);
  }
  if (type === 'true_false' || (!type && typeof q.correctAnswer === 'boolean')) {
    return buildTrueFalseQuestion(id, titleAr, titleEn, q.correctAnswer, ctx);
  }
  if (type === 'essay' || (!type && (typeof q.answer === 'string' || typeof q.correctAnswer === 'string'))) {
    const modelAnswer = buildModelAnswer(q.correctAnswer ?? q.answer, q.explanationAr);
    return { id, type: 'ESSAY', titleAr, titleEn, ...(modelAnswer ? { modelAnswer } : {}) };
  }
  fail(`${ctx}: unsupported question type "${String(q.type ?? '')}".`);
}

function mapSectionItems(rawSections: unknown, usedIds: Set<string>): Question[] {
  if (!Array.isArray(rawSections) || rawSections.length === 0) {
    fail('sections must be a non-empty array.');
  }
  const questions: Question[] = [];
  for (let sIdx = 0; sIdx < rawSections.length; sIdx++) {
    const section = asRecord(rawSections[sIdx], `Section #${sIdx + 1}`);
    const sectionTitleAr = optionalText(section.titleAr, 200);
    if (!Array.isArray(section.items) || section.items.length === 0) {
      fail(`Section #${sIdx + 1}: items must be a non-empty array.`);
    }
    for (let iIdx = 0; iIdx < section.items.length; iIdx++) {
      const ctx = `Section #${sIdx + 1} item #${iIdx + 1}`;
      const item = asRecord(section.items[iIdx], ctx);
      const id = sanitizeId(item.id, questions.length, usedIds);
      const rawPromptAr = trimmedText(item.promptAr ?? item.titleAr, `${ctx} promptAr`, 1800);
      const titleAr = sectionTitleAr ? `[${sectionTitleAr}] ${rawPromptAr}` : rawPromptAr;
      const rawPromptEn = optionalText(item.promptEn ?? item.titleEn, 1800);
      const titleEn = rawPromptEn || titleAr;
      const explicitType = typeof item.type === 'string' ? item.type.trim().toLowerCase() : '';

      if (explicitType === 'mcq' || Array.isArray(item.options)) {
        questions.push(buildMcqQuestion(id, titleAr, titleEn, item.options, item.correctAnswer, ctx));
      } else if (explicitType === 'true_false' || typeof item.correctAnswer === 'boolean') {
        questions.push(buildTrueFalseQuestion(id, titleAr, titleEn, item.correctAnswer, ctx));
      } else {
        const modelAnswer = buildModelAnswer(item.answer ?? item.correctAnswer, item.explanationAr);
        questions.push({ id, type: 'ESSAY', titleAr, titleEn, ...(modelAnswer ? { modelAnswer } : {}) });
      }
    }
  }
  return questions;
}

function buildDefaultInstructions(root: Record<string, unknown>, titleAr: string): { ar: string; en: string } {
  const customAr = optionalText(root.instructionsAr, 16000);
  const customEn = optionalText(root.instructionsEn, 16000);
  if (customAr && customEn) return { ar: customAr, en: customEn };

  const detailsAr: string[] = [];
  const detailsEn: string[] = [];
  const lessonCode = optionalText(root.lessonCode, 50);
  if (lessonCode) {
    detailsAr.push(`الدرس: ${lessonCode}`);
    detailsEn.push(`Lesson: ${lessonCode}`);
  }
  if (typeof root.totalMarks === 'number' && Number.isFinite(root.totalMarks) && root.totalMarks > 0) {
    detailsAr.push(`الدرجة الكلية: ${root.totalMarks}`);
    detailsEn.push(`Total marks: ${root.totalMarks}`);
  }
  if (typeof root.durationMinutes === 'number' && Number.isFinite(root.durationMinutes) && root.durationMinutes > 0) {
    detailsAr.push(`المدة المقترحة: ${root.durationMinutes} دقيقة`);
    detailsEn.push(`Suggested duration: ${root.durationMinutes} min`);
  }

  const baseAr = customAr || `أجب عن جميع أسئلة «${titleAr}».${detailsAr.length ? ` (${detailsAr.join(' · ')})` : ''}`;
  const baseEn = customEn || `Answer all questions for "${titleAr}".${detailsEn.length ? ` (${detailsEn.join(' · ')})` : ''}`;
  return { ar: baseAr, en: baseEn };
}

function inferKind(root: Record<string, unknown>, titleAr: string, hasSections: boolean): 'QUIZ' | 'ASSIGNMENT' {
  if (root.kind === 'QUIZ' || root.kind === 'ASSIGNMENT') return root.kind;
  if (typeof root.durationMinutes === 'number' && root.durationMinutes > 0) return 'QUIZ';
  if (!hasSections && /اختبار|امتحان|quiz/iu.test(titleAr)) return 'QUIZ';
  return 'ASSIGNMENT';
}

export function parseAssessmentJsonImport(raw: unknown): ImportedAssessment {
  const root = asRecord(raw, 'Assessment JSON');
  const titleAr = trimmedText(root.titleAr, 'titleAr', 200);
  const titleEn = optionalText(root.titleEn, 200) || titleAr;

  const hasQuestions = Array.isArray(root.questions);
  const hasSections = Array.isArray(root.sections);
  if (!hasQuestions && !hasSections) {
    fail('Assessment JSON must contain either a "questions" array or a "sections" array.');
  }

  const usedIds = new Set<string>();
  const questions = hasSections
    ? mapSectionItems(root.sections, usedIds)
    : (root.questions as unknown[]).map((entry, idx) => mapFlatQuestion(entry, idx, usedIds));

  if (questions.length < 1 || questions.length > MAX_QUESTIONS) {
    fail(`Assessment must contain between 1 and ${MAX_QUESTIONS} questions (found ${questions.length}).`);
  }

  const instructions = buildDefaultInstructions(root, titleAr);
  const validated = content({
    titleAr,
    titleEn,
    instructionsAr: instructions.ar,
    instructionsEn: instructions.en,
    questions,
  });

  return {
    kind: inferKind(root, titleAr, hasSections),
    required: typeof root.required === 'boolean' ? root.required : false,
    content: validated,
  };
}
