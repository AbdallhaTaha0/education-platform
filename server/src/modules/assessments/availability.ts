import { ApiError } from '../identity/errors.js';
import {
  OBJECTIVE_QUESTION_TYPES,
  matchingRightToken,
  type Answer,
  type Content,
  type Question,
} from './contracts.js';

let configuredCodingIdeEnv: NodeJS.ProcessEnv | undefined;

/** Injects the runtime env used by internal assessment checks without mutating process.env. */
export function setCodingIdeEnv(env?: NodeJS.ProcessEnv): void {
  configuredCodingIdeEnv = env;
}

/** Release switch. Disabled unless an operator explicitly re-enables execution. */
export function codingIdeEnabled(env?: NodeJS.ProcessEnv): boolean {
  return parseCodingIdeEnabled((env ?? configuredCodingIdeEnv ?? process.env)['CODING_IDE_ENABLED']);
}
export function parseCodingIdeEnabled(value: string | undefined): boolean {
  if (value !== undefined && value !== 'true' && value !== 'false') throw new Error('Invalid CODING_IDE_ENABLED (true or false required).');
  return value === 'true';
}
export function requireCodingIde(env?: NodeJS.ProcessEnv): void {
  if (!codingIdeEnabled(env)) throw new ApiError(503, 'IDE_DISABLED', 'Coding practice and assessments are temporarily unavailable.');
}
export function choiceOnly(value: unknown): value is Content {
  const questions = (value as Partial<Content> | null)?.questions;
  return (
    Array.isArray(questions) &&
    questions.length > 0 &&
    questions.every((q) => OBJECTIVE_QUESTION_TYPES.has(q.type))
  );
}
export function hasEssay(value: unknown): boolean {
  const questions = (value as Partial<Content> | null)?.questions;
  return Array.isArray(questions) && questions.some((q) => q.type === 'ESSAY');
}
export function availableWithoutIde(value: unknown): value is Content {
  const questions = (value as Partial<Content> | null)?.questions;
  return (
    Array.isArray(questions) &&
    questions.length > 0 &&
    questions.every((q) => OBJECTIVE_QUESTION_TYPES.has(q.type) || q.type === 'ESSAY')
  );
}
export function requireAvailableAssessment(value: unknown): void {
  if (!availableWithoutIde(value)) requireCodingIde();
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_INDIC = '۰۱۲۳۴۵۶۷۸۹';

function normalizeShortText(raw: string, caseSensitive: boolean, normalizeDigits: boolean): string {
  let out = raw.trim().replace(/\s+/g, ' ');
  if (normalizeDigits) {
    out = out.replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)));
    out = out.replace(/[۰-۹]/g, (d) => String(PERSIAN_INDIC.indexOf(d)));
  }
  if (!caseSensitive) out = out.toLowerCase();
  return out;
}

function gradeOneObjective(q: Question, ans: Answer | undefined, seed: string): boolean {
  switch (q.type) {
    case 'CHOICE':
      return Boolean(ans?.choiceId && ans.choiceId === q.correctChoiceId);
    case 'TRUE_FALSE':
      return typeof ans?.boolValue === 'boolean' && ans.boolValue === q.correctBool;
    case 'MULTI_SELECT': {
      const expected = new Set(q.correctChoiceIds ?? []);
      const got = new Set(ans?.choiceIds ?? []);
      if (expected.size === 0 || got.size !== expected.size) return false;
      for (const id of expected) {
        if (!got.has(id)) return false;
      }
      return true;
    }
    case 'SHORT_ANSWER': {
      if (!ans?.text?.trim()) return false;
      const cs = q.caseSensitive === true;
      const nd = q.normalizeArabicDigits !== false;
      const studentNorm = normalizeShortText(ans.text, cs, nd);
      return (q.acceptedAnswers ?? []).some((acc) => normalizeShortText(acc, cs, nd) === studentNorm);
    }
    case 'ORDERING': {
      const expected = q.correctOrder ?? [];
      const got = ans?.orderedIds ?? [];
      if (expected.length === 0 || got.length !== expected.length) return false;
      return expected.every((id, i) => got[i] === id);
    }
    case 'MATCHING': {
      const pairs = q.pairs ?? [];
      if (pairs.length === 0) return false;
      const map = ans?.matches ?? {};
      const qSeed = `${seed}:${q.id}`;
      return pairs.every((p) => map[p.id] === matchingRightToken(qSeed, p.id));
    }
    default:
      return false;
  }
}

/** Private answer keys stay on the server; safe per-question feedback only. */
export function gradeChoices(c: Content, submitted: Answer[], seed = 'public') {
  const showExplanations = c.showExplanations !== false;
  const questions = c.questions
    .filter((q) => OBJECTIVE_QUESTION_TYPES.has(q.type))
    .map((q) => {
      const ans = submitted.find((a) => a.questionId === q.id);
      const correct = gradeOneObjective(q, ans, seed);
      return {
        questionId: q.id,
        correct,
        checksPassed: correct ? 1 : 0,
        checksTotal: 1,
        ...(showExplanations && q.explanationAr ? { explanationAr: q.explanationAr } : {}),
        ...(showExplanations && q.explanationEn ? { explanationEn: q.explanationEn } : {}),
      };
    });
  const total = questions.length;
  const passedCount = questions.filter((q) => q.correct).length;
  const scorePercent = total > 0 ? Math.round((passedCount / total) * 100) : 0;
  return { correct: questions.every((q) => q.correct), scorePercent, questions };
}
