import { ApiError } from '../identity/errors.js';
import type { Content, Answer } from './contracts.js';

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
  return Array.isArray(questions) && questions.length > 0 && questions.every((q) => q.type === 'CHOICE');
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
    questions.every((q) => q.type === 'CHOICE' || q.type === 'ESSAY')
  );
}
export function requireAvailableAssessment(value: unknown): void {
  if (!availableWithoutIde(value)) requireCodingIde();
}
/** Private answer keys stay on the server; safe per-question feedback only. */
export function gradeChoices(c: Content, submitted: Answer[]) {
  const showExplanations = c.showExplanations !== false;
  const questions = c.questions
    .filter((q) => q.type === 'CHOICE')
    .map((q) => {
      const correct = submitted.find((a) => a.questionId === q.id)?.choiceId === q.correctChoiceId;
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
