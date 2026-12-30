import { createHash } from 'node:crypto';
import { ApiError } from '../identity/errors.js';
import { isValidEssayStorageKey, MAX_ESSAY_IMAGE_BYTES } from '../assessments/essay-image.js';

export const MAX_EXAM_QUESTIONS = 100;
export const MAX_EXAM_CONTENT_BYTES = 500_000;
export const MAX_EXAM_ANSWERS_BYTES = 350_000;
export const MAX_EXAM_IMAGE_BYTES = MAX_ESSAY_IMAGE_BYTES;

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

export const EXAM_CODE_LANGUAGES: readonly ExamCodeLanguage[] = [
  'javascript',
  'python',
  'html',
  'css',
  'sql',
  'pseudocode',
  'text',
];

export const EXAM_QUESTION_TYPES: readonly ExamQuestionType[] = [
  'SINGLE_CHOICE',
  'TRUE_FALSE',
  'MULTI_SELECT',
  'SHORT_ANSWER',
  'ORDERING',
  'MATCHING',
  'ESSAY',
];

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

interface BaseExamQuestion {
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
}

export interface SingleChoiceQuestion extends BaseExamQuestion {
  type: 'SINGLE_CHOICE';
  choices: ExamChoice[];
  correctChoiceId: string;
}

export interface TrueFalseQuestion extends BaseExamQuestion {
  type: 'TRUE_FALSE';
  correctBool: boolean;
}

export interface MultiSelectQuestion extends BaseExamQuestion {
  type: 'MULTI_SELECT';
  choices: ExamChoice[];
  correctChoiceIds: string[];
  partialCredit?: boolean;
}

export interface ShortAnswerQuestion extends BaseExamQuestion {
  type: 'SHORT_ANSWER';
  acceptedAnswers: string[];
  caseSensitive?: boolean;
  trimWhitespace?: boolean;
  normalizeArabicDigits?: boolean;
}

export interface OrderingQuestion extends BaseExamQuestion {
  type: 'ORDERING';
  items: ExamOrderingItem[];
  correctOrder: string[];
  partialCredit?: boolean;
}

export interface MatchingQuestion extends BaseExamQuestion {
  type: 'MATCHING';
  pairs: ExamMatchingPair[];
  partialCredit?: boolean;
}

export interface EssayExamQuestion extends BaseExamQuestion {
  type: 'ESSAY';
  modelAnswer?: string;
}

export type ExamQuestion =
  | SingleChoiceQuestion
  | TrueFalseQuestion
  | MultiSelectQuestion
  | ShortAnswerQuestion
  | OrderingQuestion
  | MatchingQuestion
  | EssayExamQuestion;

export interface ExamContent {
  questions: ExamQuestion[];
}

export interface PublicMatchingSideItem {
  id: string;
  textAr: string;
  textEn: string;
}

export type PublicExamQuestion =
  | (Omit<SingleChoiceQuestion, 'correctChoiceId' | 'explanationAr' | 'explanationEn'>)
  | (Omit<TrueFalseQuestion, 'correctBool' | 'explanationAr' | 'explanationEn'>)
  | (Omit<MultiSelectQuestion, 'correctChoiceIds' | 'explanationAr' | 'explanationEn'>)
  | (Omit<ShortAnswerQuestion, 'acceptedAnswers' | 'explanationAr' | 'explanationEn'>)
  | (Omit<OrderingQuestion, 'correctOrder' | 'explanationAr' | 'explanationEn'>)
  | (Omit<MatchingQuestion, 'pairs' | 'explanationAr' | 'explanationEn'> & {
      leftItems: PublicMatchingSideItem[];
      rightItems: PublicMatchingSideItem[];
    })
  | (Omit<EssayExamQuestion, 'modelAnswer' | 'explanationAr' | 'explanationEn'>);

export interface PublicExamContent {
  questions: PublicExamQuestion[];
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

const invalid = (msg = 'Comprehensive exam input is invalid.'): never => {
  throw new ApiError(400, 'VALIDATION_ERROR', msg);
};

export function asObject(v: unknown, msg?: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return invalid(msg);
  return v as Record<string, unknown>;
}

export function reqText(v: unknown, max: number, label = 'Field'): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) {
    return invalid(`${label} must be a non-empty string up to ${max} chars.`);
  }
  return v.trim();
}

export function optText(v: unknown, max: number): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') return invalid('Optional text field must be a string.');
  const trimmed = v.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > max) return invalid(`Text exceeds ${max} characters.`);
  return trimmed;
}

export function reqKey(v: unknown, label = 'Identifier'): string {
  const s = reqText(v, 100, label);
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return invalid(`${label} contains invalid characters.`);
  return s;
}

export function examQuestionImagePrefix(examId: string): string {
  return `exam-questions/${examId}/`;
}

export function examEssayImagePrefix(studentId: string, examId: string): string {
  return `exam-essays/${examId}/${studentId}/`;
}

export function isValidExamStorageKey(storageKey: string): boolean {
  if (!storageKey || storageKey.length > 260) return false;
  if (storageKey.includes('..') || storageKey.includes('\\')) return false;
  return (
    /^exam-questions\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(storageKey) ||
    /^exam-essays\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(storageKey) ||
    /^exam-covers\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(storageKey) ||
    isValidEssayStorageKey(storageKey)
  );
}

function validateImageRef(v: unknown, requiredPrefix?: string): ExamImageRef {
  const o = asObject(v, 'Image reference must be an object.');
  if (typeof o.storageKey !== 'string' || !isValidExamStorageKey(o.storageKey)) {
    return invalid('Invalid image storage key.');
  }
  if (requiredPrefix && !o.storageKey.startsWith(requiredPrefix)) {
    return invalid('Image storage key does not belong to this scope.');
  }
  const filename = reqText(o.filename, 180, 'Image filename');
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
    return invalid('Invalid image filename.');
  }
  if (o.mime !== 'image/jpeg' && o.mime !== 'image/png' && o.mime !== 'image/webp') {
    return invalid('Unsupported image MIME type.');
  }
  if (!Number.isInteger(o.size) || (o.size as number) < 1 || (o.size as number) > MAX_EXAM_IMAGE_BYTES) {
    return invalid('Image size is out of allowed range.');
  }
  return {
    storageKey: o.storageKey,
    filename,
    mime: o.mime,
    size: o.size as number,
  };
}

function validateCodeSnippet(v: unknown): ExamCodeSnippet | undefined {
  if (v === undefined || v === null) return undefined;
  const o = asObject(v, 'codeSnippet must be an object.');
  const lang = typeof o.language === 'string' ? o.language.trim().toLowerCase() : 'javascript';
  if (!EXAM_CODE_LANGUAGES.includes(lang as ExamCodeLanguage)) {
    return invalid(`Unsupported code language: ${lang}`);
  }
  if (typeof o.code !== 'string' || !o.code.trim() || o.code.length > 16_000) {
    return invalid('codeSnippet.code must be a non-empty string up to 16000 chars.');
  }
  return { language: lang as ExamCodeLanguage, code: o.code.replace(/\r\n/g, '\n') };
}

function validateChoices(raw: unknown, label: string): ExamChoice[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 8) {
    return invalid(`${label} must contain between 2 and 8 choices.`);
  }
  const choices = raw.map((item, idx) => {
    const c = asObject(item, `${label} choice #${idx + 1}`);
    const textAr = reqText(c.textAr, 2000, `${label} choice textAr`);
    const textEn = optText(c.textEn, 2000) ?? textAr;
    return {
      id: reqKey(c.id ?? `c${idx + 1}`, `${label} choice id`),
      textAr,
      textEn,
    };
  });
  if (new Set(choices.map((c) => c.id)).size !== choices.length) {
    return invalid(`${label} choice IDs must be unique.`);
  }
  return choices;
}

export function validateExamContent(v: unknown, questionImagePrefix?: string): ExamContent {
  const o = asObject(v, 'Exam content must be an object.');
  if (!Array.isArray(o.questions) || o.questions.length < 1 || o.questions.length > MAX_EXAM_QUESTIONS) {
    return invalid(`questions must contain between 1 and ${MAX_EXAM_QUESTIONS} items.`);
  }

  const questions = o.questions.map((entry, idx): ExamQuestion => {
    const q = asObject(entry, `Question #${idx + 1}`);
    const ctx = `Question #${idx + 1}`;
    const type = q.type as ExamQuestionType;
    if (!EXAM_QUESTION_TYPES.includes(type)) {
      return invalid(`${ctx}: unsupported question type.`);
    }
    const titleAr = reqText(q.titleAr, 4000, `${ctx} titleAr`);
    const titleEn = optText(q.titleEn, 4000) ?? titleAr;
    const points = q.points === undefined || q.points === null ? 1 : q.points;
    if (typeof points !== 'number' || !Number.isInteger(points) || points < 1 || points > 100) {
      return invalid(`${ctx}: points must be an integer between 1 and 100.`);
    }
    const passageAr = optText(q.passageAr, 8000);
    const passageEn = optText(q.passageEn, 8000);
    const codeSnippet = validateCodeSnippet(q.codeSnippet);
    const image =
      q.image !== undefined && q.image !== null
        ? validateImageRef(q.image, questionImagePrefix)
        : undefined;
    const explanationAr = optText(q.explanationAr, 4000);
    const explanationEn = optText(q.explanationEn, 4000);

    const base = {
      id: reqKey(q.id, `${ctx} id`),
      titleAr,
      titleEn,
      points,
      ...(passageAr ? { passageAr } : {}),
      ...(passageEn ? { passageEn } : {}),
      ...(codeSnippet ? { codeSnippet } : {}),
      ...(image ? { image } : {}),
      ...(explanationAr ? { explanationAr } : {}),
      ...(explanationEn ? { explanationEn } : {}),
    };

    switch (type) {
      case 'SINGLE_CHOICE': {
        const choices = validateChoices(q.choices, ctx);
        const correctChoiceId = reqKey(q.correctChoiceId, `${ctx} correctChoiceId`);
        if (!choices.some((c) => c.id === correctChoiceId)) {
          return invalid(`${ctx}: correctChoiceId must match one of the choices.`);
        }
        return { ...base, type: 'SINGLE_CHOICE', choices, correctChoiceId };
      }
      case 'TRUE_FALSE': {
        if (typeof q.correctBool !== 'boolean') {
          return invalid(`${ctx}: correctBool must be true or false.`);
        }
        return { ...base, type: 'TRUE_FALSE', correctBool: q.correctBool };
      }
      case 'MULTI_SELECT': {
        const choices = validateChoices(q.choices, ctx);
        if (!Array.isArray(q.correctChoiceIds) || q.correctChoiceIds.length < 1) {
          return invalid(`${ctx}: correctChoiceIds must contain at least 1 choice.`);
        }
        const correctChoiceIds = [...new Set(q.correctChoiceIds.map((x) => reqKey(x, `${ctx} correctChoiceId`)))];
        const validIds = new Set(choices.map((c) => c.id));
        if (correctChoiceIds.some((id) => !validIds.has(id))) {
          return invalid(`${ctx}: every correctChoiceId must match one of the choices.`);
        }
        return {
          ...base,
          type: 'MULTI_SELECT',
          choices,
          correctChoiceIds,
          ...(q.partialCredit === true ? { partialCredit: true } : {}),
        };
      }
      case 'SHORT_ANSWER': {
        if (!Array.isArray(q.acceptedAnswers) || q.acceptedAnswers.length < 1 || q.acceptedAnswers.length > 20) {
          return invalid(`${ctx}: acceptedAnswers must contain between 1 and 20 strings.`);
        }
        const acceptedAnswers = q.acceptedAnswers.map((a) => reqText(a, 300, `${ctx} acceptedAnswer`));
        return {
          ...base,
          type: 'SHORT_ANSWER',
          acceptedAnswers,
          ...(q.caseSensitive === true ? { caseSensitive: true } : {}),
          ...(q.trimWhitespace === false ? { trimWhitespace: false } : {}),
          ...(q.normalizeArabicDigits === false ? { normalizeArabicDigits: false } : {}),
        };
      }
      case 'ORDERING': {
        if (!Array.isArray(q.items) || q.items.length < 2 || q.items.length > 12) {
          return invalid(`${ctx}: ordering items must contain between 2 and 12 entries.`);
        }
        const items = q.items.map((item, i) => {
          const it = asObject(item, `${ctx} item #${i + 1}`);
          const textAr = reqText(it.textAr, 1000, `${ctx} item textAr`);
          const textEn = optText(it.textEn, 1000) ?? textAr;
          return {
            id: reqKey(it.id ?? `i${i + 1}`, `${ctx} item id`),
            textAr,
            textEn,
            ...(it.isCode === true ? { isCode: true } : {}),
          };
        });
        const itemIds = items.map((it) => it.id);
        if (new Set(itemIds).size !== itemIds.length) {
          return invalid(`${ctx}: ordering item IDs must be unique.`);
        }
        const correctOrderRaw = Array.isArray(q.correctOrder) && q.correctOrder.length > 0 ? q.correctOrder : itemIds;
        const correctOrder = correctOrderRaw.map((x) => reqKey(x, `${ctx} correctOrder id`));
        if (
          correctOrder.length !== itemIds.length ||
          new Set(correctOrder).size !== itemIds.length ||
          correctOrder.some((id) => !itemIds.includes(id))
        ) {
          return invalid(`${ctx}: correctOrder must be an exact permutation of item IDs.`);
        }
        return {
          ...base,
          type: 'ORDERING',
          items,
          correctOrder,
          ...(q.partialCredit === true ? { partialCredit: true } : {}),
        };
      }
      case 'MATCHING': {
        if (!Array.isArray(q.pairs) || q.pairs.length < 2 || q.pairs.length > 10) {
          return invalid(`${ctx}: matching pairs must contain between 2 and 10 entries.`);
        }
        const pairs = q.pairs.map((item, i) => {
          const p = asObject(item, `${ctx} pair #${i + 1}`);
          const leftAr = reqText(p.leftAr, 1000, `${ctx} leftAr`);
          const leftEn = optText(p.leftEn, 1000) ?? leftAr;
          const rightAr = reqText(p.rightAr, 1000, `${ctx} rightAr`);
          const rightEn = optText(p.rightEn, 1000) ?? rightAr;
          return {
            id: reqKey(p.id ?? `p${i + 1}`, `${ctx} pair id`),
            leftAr,
            leftEn,
            rightAr,
            rightEn,
          };
        });
        if (new Set(pairs.map((p) => p.id)).size !== pairs.length) {
          return invalid(`${ctx}: matching pair IDs must be unique.`);
        }
        return {
          ...base,
          type: 'MATCHING',
          pairs,
          partialCredit: q.partialCredit !== false,
        };
      }
      case 'ESSAY': {
        const modelAnswer = optText(q.modelAnswer, 6000);
        return {
          ...base,
          type: 'ESSAY',
          ...(modelAnswer ? { modelAnswer } : {}),
        };
      }
    }
  });

  if (new Set(questions.map((q) => q.id)).size !== questions.length) {
    return invalid('Question IDs must be unique within an exam.');
  }

  const out: ExamContent = { questions };
  if (Buffer.byteLength(JSON.stringify(out), 'utf8') > MAX_EXAM_CONTENT_BYTES) {
    return invalid('Exam content exceeds maximum allowed size.');
  }
  return out;
}

export function computeExamTotalPoints(c: ExamContent): number {
  return c.questions.reduce((sum, q) => sum + (q.points ?? 1), 0);
}

/** Deterministic SHA-256 hash shuffle so reloads keep the exact same student order. */
export function deterministicShuffle<T extends { id: string }>(items: readonly T[], seed: string): T[] {
  return [...items].sort((a, b) => {
    const ha = createHash('sha256').update(`${seed}:${a.id}`).digest('hex');
    const hb = createHash('sha256').update(`${seed}:${b.id}`).digest('hex');
    return ha < hb ? -1 : ha > hb ? 1 : 0;
  });
}

/**
 * Generates an opaque per-attempt token for a matching question's right-side item
 * so inspecting the browser network payload NEVER reveals which right item maps
 * to which left item.
 */
export function matchingRightToken(seed: string, questionId: string, pairId: string): string {
  return createHash('sha256')
    .update(`match:${seed}:${questionId}:${pairId}`)
    .digest('hex')
    .slice(0, 12);
}

/**
 * Returns student-safe exam content with ALL answer keys & explanations stripped.
 */
export function publicExamContent(
  c: ExamContent,
  seed: string,
  shuffleQuestions: boolean,
  shuffleChoices: boolean,
): PublicExamContent {
  const orderedQuestions = shuffleQuestions ? deterministicShuffle(c.questions, `${seed}:q`) : c.questions;

  const questions: PublicExamQuestion[] = orderedQuestions.map((q) => {
    const base = {
      id: q.id,
      titleAr: q.titleAr,
      titleEn: q.titleEn,
      points: q.points,
      ...(q.passageAr ? { passageAr: q.passageAr } : {}),
      ...(q.passageEn ? { passageEn: q.passageEn } : {}),
      ...(q.codeSnippet ? { codeSnippet: q.codeSnippet } : {}),
      ...(q.image ? { image: q.image } : {}),
    };

    switch (q.type) {
      case 'SINGLE_CHOICE':
        return {
          ...base,
          type: 'SINGLE_CHOICE',
          choices: shuffleChoices ? deterministicShuffle(q.choices, `${seed}:c:${q.id}`) : q.choices,
        };
      case 'TRUE_FALSE':
        return {
          ...base,
          type: 'TRUE_FALSE',
        };
      case 'MULTI_SELECT':
        return {
          ...base,
          type: 'MULTI_SELECT',
          choices: shuffleChoices ? deterministicShuffle(q.choices, `${seed}:c:${q.id}`) : q.choices,
          ...(q.partialCredit ? { partialCredit: true } : {}),
        };
      case 'SHORT_ANSWER':
        return {
          ...base,
          type: 'SHORT_ANSWER',
          ...(q.caseSensitive ? { caseSensitive: true } : {}),
          ...(q.trimWhitespace === false ? { trimWhitespace: false } : {}),
          ...(q.normalizeArabicDigits === false ? { normalizeArabicDigits: false } : {}),
        };
      case 'ORDERING': {
        let shuffled = deterministicShuffle(q.items, `${seed}:ord:${q.id}`);
        // Avoid showing the already-solved order when there are >= 2 items
        if (
          shuffled.length >= 2 &&
          shuffled.every((it, i) => it.id === q.correctOrder[i])
        ) {
          shuffled = [...shuffled.slice(1), shuffled[0]!];
        }
        return {
          ...base,
          type: 'ORDERING',
          items: shuffled,
          ...(q.partialCredit ? { partialCredit: true } : {}),
        };
      }
      case 'MATCHING': {
        const leftItems: PublicMatchingSideItem[] = q.pairs.map((p) => ({
          id: p.id,
          textAr: p.leftAr,
          textEn: p.leftEn,
        }));
        const rightWithTokens: PublicMatchingSideItem[] = q.pairs.map((p) => ({
          id: matchingRightToken(seed, q.id, p.id),
          textAr: p.rightAr,
          textEn: p.rightEn,
        }));
        let rightShuffled = deterministicShuffle(rightWithTokens, `${seed}:mr:${q.id}`);
        const expectedOrder = q.pairs.map((p) => matchingRightToken(seed, q.id, p.id));
        if (
          rightShuffled.length >= 2 &&
          rightShuffled.every((it, i) => it.id === expectedOrder[i])
        ) {
          rightShuffled = [...rightShuffled.slice(1), rightShuffled[0]!];
        }
        return {
          ...base,
          type: 'MATCHING',
          leftItems,
          rightItems: rightShuffled,
          ...(q.partialCredit !== false ? { partialCredit: true } : {}),
        };
      }
      case 'ESSAY':
        return {
          ...base,
          type: 'ESSAY',
        };
    }
  });

  return { questions };
}

export function validateExamAnswers(
  raw: unknown,
  c: ExamContent,
  allowIncomplete: boolean,
  essayPrefix?: string,
  matchingSeed?: string,
): ExamAnswer[] {
  if (!Array.isArray(raw)) return invalid('answers must be an array.');
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of raw) {
    const o = asObject(item, 'Answer item must be an object.');
    if (typeof o.questionId !== 'string') return invalid('Answer questionId must be a string.');
    if (byId.has(o.questionId)) return invalid('Duplicate answer for questionId.');
    byId.set(o.questionId, o);
  }

  const out: ExamAnswer[] = [];
  for (const q of c.questions) {
    const a = byId.get(q.id);
    if (!a) {
      if (allowIncomplete) {
        out.push({ questionId: q.id });
        continue;
      }
      return invalid(`Missing answer for question ${q.id}.`);
    }

    switch (q.type) {
      case 'SINGLE_CHOICE': {
        const choiceId = typeof a.choiceId === 'string' ? a.choiceId.trim() : '';
        if (choiceId && !q.choices.some((ch) => ch.id === choiceId)) {
          return invalid(`Invalid choiceId for question ${q.id}.`);
        }
        if (!allowIncomplete && !choiceId) return invalid(`Answer required for question ${q.id}.`);
        out.push({ questionId: q.id, ...(choiceId ? { choiceId } : {}) });
        break;
      }
      case 'TRUE_FALSE': {
        const val = a.boolValue;
        if (val !== undefined && val !== null && typeof val !== 'boolean') {
          return invalid(`boolValue must be boolean for question ${q.id}.`);
        }
        if (!allowIncomplete && typeof val !== 'boolean') {
          return invalid(`Answer required for question ${q.id}.`);
        }
        out.push({ questionId: q.id, ...(typeof val === 'boolean' ? { boolValue: val } : {}) });
        break;
      }
      case 'MULTI_SELECT': {
        const validSet = new Set(q.choices.map((ch) => ch.id));
        const rawIds = a.choiceIds;
        if (rawIds !== undefined && !Array.isArray(rawIds)) {
          return invalid(`choiceIds must be an array for question ${q.id}.`);
        }
        const choiceIds = [...new Set((rawIds ?? []).filter((x): x is string => typeof x === 'string' && x.trim().length > 0))];
        if (choiceIds.some((id) => !validSet.has(id))) {
          return invalid(`Invalid choiceId in choiceIds for question ${q.id}.`);
        }
        if (!allowIncomplete && choiceIds.length === 0) {
          return invalid(`Select at least one choice for question ${q.id}.`);
        }
        out.push({ questionId: q.id, ...(choiceIds.length ? { choiceIds } : {}) });
        break;
      }
      case 'SHORT_ANSWER': {
        if (a.text !== undefined && a.text !== null && typeof a.text !== 'string') {
          return invalid(`text must be a string for question ${q.id}.`);
        }
        const text = typeof a.text === 'string' ? a.text.slice(0, 500) : '';
        if (!allowIncomplete && !text.trim()) {
          return invalid(`Answer required for question ${q.id}.`);
        }
        out.push({ questionId: q.id, ...(text ? { text } : {}) });
        break;
      }
      case 'ORDERING': {
        const validSet = new Set(q.items.map((it) => it.id));
        if (a.orderedIds !== undefined && !Array.isArray(a.orderedIds)) {
          return invalid(`orderedIds must be an array for question ${q.id}.`);
        }
        const orderedIds = [...new Set((a.orderedIds ?? []).filter((x): x is string => typeof x === 'string'))];
        if (orderedIds.some((id) => !validSet.has(id))) {
          return invalid(`Invalid item id in orderedIds for question ${q.id}.`);
        }
        if (!allowIncomplete && orderedIds.length !== q.items.length) {
          return invalid(`Order all items for question ${q.id}.`);
        }
        out.push({ questionId: q.id, ...(orderedIds.length ? { orderedIds } : {}) });
        break;
      }
      case 'MATCHING': {
        const rawMatches = a.matches;
        if (rawMatches !== undefined && rawMatches !== null && (typeof rawMatches !== 'object' || Array.isArray(rawMatches))) {
          return invalid(`matches must be an object for question ${q.id}.`);
        }
        const validLeft = new Set(q.pairs.map((p) => p.id));
        const validRight = matchingSeed
          ? new Set(q.pairs.map((p) => matchingRightToken(matchingSeed, q.id, p.id)))
          : null;
        const matches: Record<string, string> = {};
        if (rawMatches && typeof rawMatches === 'object') {
          for (const [k, v] of Object.entries(rawMatches as Record<string, unknown>)) {
            if (!validLeft.has(k)) continue;
            if (typeof v === 'string' && v.trim()) {
              const token = v.trim();
              if (validRight && !validRight.has(token)) {
                return invalid(`Invalid matching token for question ${q.id}.`);
              }
              matches[k] = token;
            }
          }
        }
        if (!allowIncomplete && Object.keys(matches).length < q.pairs.length) {
          return invalid(`Complete all matches for question ${q.id}.`);
        }
        out.push({ questionId: q.id, ...(Object.keys(matches).length ? { matches } : {}) });
        break;
      }
      case 'ESSAY': {
        if (a.text !== undefined && a.text !== null && typeof a.text !== 'string') {
          return invalid(`Essay text must be a string for question ${q.id}.`);
        }
        const text = typeof a.text === 'string' ? a.text.slice(0, 16_000).trim() : '';
        const image =
          a.image !== undefined && a.image !== null
            ? validateImageRef(a.image, essayPrefix)
            : undefined;
        if (!allowIncomplete && !text && !image) {
          return invalid(`Essay answer or photo required for question ${q.id}.`);
        }
        out.push({
          questionId: q.id,
          ...(text ? { text } : {}),
          ...(image ? { image } : {}),
        });
        break;
      }
    }
  }

  if (Buffer.byteLength(JSON.stringify(out), 'utf8') > MAX_EXAM_ANSWERS_BYTES) {
    return invalid('Submitted answers exceed maximum allowed size.');
  }
  return out;
}

export function isJsonParseObject(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

export function parseStoredContent(raw: unknown): ExamContent {
  const obj = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  const o = obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj as Record<string, unknown>) : {};
  const questions = Array.isArray(o.questions) ? (o.questions as ExamQuestion[]) : [];
  return { questions };
}

export function parseStoredAnswers(raw: unknown): ExamAnswer[] {
  const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  return Array.isArray(parsed) ? (parsed as ExamAnswer[]) : [];
}
