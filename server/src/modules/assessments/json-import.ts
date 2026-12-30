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

function extractExtras(q: Record<string, unknown>): Pick<Question, 'codeSnippet' | 'passageAr' | 'passageEn' | 'explanationAr' | 'explanationEn'> {
  const passageAr = optionalText(q.passageAr, 6000);
  const passageEn = optionalText(q.passageEn, 6000);
  const explanationAr = optionalText(q.explanationAr, 2000);
  const explanationEn = optionalText(q.explanationEn, 2000);
  let codeSnippet: Question['codeSnippet'];
  if (q.codeSnippet && typeof q.codeSnippet === 'object' && !Array.isArray(q.codeSnippet)) {
    const cs = q.codeSnippet as Record<string, unknown>;
    if (typeof cs.code === 'string' && cs.code.trim()) {
      const lang = typeof cs.language === 'string' ? cs.language : 'text';
      codeSnippet = { language: lang as NonNullable<Question['codeSnippet']>['language'], code: cs.code };
    }
  }
  return {
    ...(passageAr ? { passageAr } : {}),
    ...(passageEn ? { passageEn } : {}),
    ...(codeSnippet ? { codeSnippet } : {}),
    ...(explanationAr ? { explanationAr } : {}),
    ...(explanationEn ? { explanationEn } : {}),
  };
}

function mapFlatQuestion(entry: unknown, index: number, usedIds: Set<string>): Question {
  const ctx = `Question #${index + 1}`;
  const q = asRecord(entry, ctx);
  const id = sanitizeId(q.id, index, usedIds);
  const titleAr = trimmedText(q.promptAr ?? q.titleAr, `${ctx} promptAr`, 2000);
  const titleEn = optionalText(q.promptEn ?? q.titleEn, 2000) || titleAr;
  const rawType = typeof q.type === 'string' ? q.type.trim() : '';
  const type = rawType.toLowerCase();
  const extras = extractExtras(q);

  if (type === 'mcq' || type === 'single_choice' || type === 'choice' || (!type && Array.isArray(q.options))) {
    return { ...buildMcqQuestion(id, titleAr, titleEn, q.options, q.correctAnswer, ctx), ...extras };
  }
  // Keep lowercase 'true_false' mapping to legacy CHOICE for 100% backward compatibility.
  if (rawType === 'true_false' || (!rawType && typeof q.correctAnswer === 'boolean')) {
    return { ...buildTrueFalseQuestion(id, titleAr, titleEn, q.correctAnswer, ctx), ...extras };
  }
  if (rawType === 'TRUE_FALSE' || typeof q.correctBool === 'boolean') {
    const boolVal = typeof q.correctBool === 'boolean' ? q.correctBool : q.correctAnswer;
    if (typeof boolVal !== 'boolean') fail(`${ctx}: TRUE_FALSE correctBool/correctAnswer must be boolean.`);
    return { id, type: 'TRUE_FALSE', titleAr, titleEn, correctBool: boolVal, ...extras };
  }
  if (type === 'multi_select') {
    const rawOpts = q.options ?? q.choices;
    if (!Array.isArray(rawOpts) || rawOpts.length < 2 || rawOpts.length > 8) {
      fail(`${ctx}: multi_select options must contain 2..8 choices.`);
    }
    const choices = rawOpts.map((opt, idx) => {
      if (typeof opt === 'string') return { id: CHOICE_IDS[idx]!, textAr: opt.trim(), textEn: opt.trim() };
      const rec = asRecord(opt, `${ctx} choice ${idx + 1}`);
      return { id: String(rec.id ?? CHOICE_IDS[idx]!), textAr: String(rec.textAr ?? ''), textEn: String(rec.textEn ?? rec.textAr ?? '') };
    });
    const rawCorrect = Array.isArray(q.correctChoiceIds)
      ? q.correctChoiceIds
      : Array.isArray(q.correctAnswers)
        ? q.correctAnswers
        : [];
    const correctChoiceIds = rawCorrect.map((x) =>
      typeof x === 'number' ? choices[x]?.id ?? '' : String(x),
    ).filter(Boolean);
    if (!correctChoiceIds.length) fail(`${ctx}: multi_select requires at least one correct choice.`);
    return { id, type: 'MULTI_SELECT', titleAr, titleEn, choices, correctChoiceIds, ...extras };
  }
  if (type === 'short_answer') {
    const accepted = Array.isArray(q.acceptedAnswers)
      ? q.acceptedAnswers.map((x) => String(x).trim()).filter(Boolean)
      : typeof q.correctAnswer === 'string' && q.correctAnswer.trim()
        ? [q.correctAnswer.trim()]
        : [];
    if (!accepted.length) fail(`${ctx}: short_answer requires acceptedAnswers.`);
    return {
      id,
      type: 'SHORT_ANSWER',
      titleAr,
      titleEn,
      acceptedAnswers: accepted,
      caseSensitive: q.caseSensitive === true,
      normalizeArabicDigits: q.normalizeArabicDigits !== false,
      ...extras,
    };
  }
  if (type === 'ordering') {
    if (!Array.isArray(q.items) || q.items.length < 2) fail(`${ctx}: ordering requires at least 2 items.`);
    const items = q.items.map((it, idx) => {
      if (typeof it === 'string') return { id: `i${idx + 1}`, textAr: it.trim(), textEn: it.trim() };
      const rec = asRecord(it, `${ctx} item ${idx + 1}`);
      return {
        id: String(rec.id ?? `i${idx + 1}`),
        textAr: String(rec.textAr ?? ''),
        textEn: String(rec.textEn ?? rec.textAr ?? ''),
        ...(rec.isCode === true ? { isCode: true } : {}),
      };
    });
    const correctOrder = Array.isArray(q.correctOrder) ? q.correctOrder.map(String) : items.map((i) => i.id);
    return { id, type: 'ORDERING', titleAr, titleEn, items, correctOrder, ...extras };
  }
  if (type === 'matching') {
    if (!Array.isArray(q.pairs) || q.pairs.length < 2) fail(`${ctx}: matching requires at least 2 pairs.`);
    const pairs = q.pairs.map((p, idx) => {
      const rec = asRecord(p, `${ctx} pair ${idx + 1}`);
      return {
        id: String(rec.id ?? `p${idx + 1}`),
        leftAr: String(rec.leftAr ?? ''),
        leftEn: String(rec.leftEn ?? rec.leftAr ?? ''),
        rightAr: String(rec.rightAr ?? ''),
        rightEn: String(rec.rightEn ?? rec.rightAr ?? ''),
      };
    });
    return { id, type: 'MATCHING', titleAr, titleEn, pairs, ...extras };
  }
  if (type === 'essay' || (!type && (typeof q.answer === 'string' || typeof q.correctAnswer === 'string'))) {
    const modelAnswer = buildModelAnswer(q.correctAnswer ?? q.answer, q.explanationAr);
    return { id, type: 'ESSAY', titleAr, titleEn, ...(modelAnswer ? { modelAnswer } : {}), ...extras };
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
