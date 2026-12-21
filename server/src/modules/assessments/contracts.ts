import { ApiError } from '../identity/errors.js';
import { programSpec, type ProgramSpec } from './program-contracts.js';
import { isValidEssayStorageKey, MAX_ESSAY_IMAGE_BYTES } from './essay-image.js';

export type IDEMode = 'javascript' | 'web' | 'python';
export function ideMode(v: unknown): IDEMode { if (v === undefined) return 'javascript'; if (v === 'javascript' || v === 'web' || v === 'python') return v; return invalid(); }
export interface SourceFiles { html: string; css: string; javascript: string; python?: string }
export type CheckType = 'exists' | 'text' | 'value' | 'attribute' | 'style' | 'function' | 'console';
export interface Check {
  type: CheckType; selector?: string; name?: string; expected?: unknown; args?: unknown[];
  steps?: Array<{ action: 'click' | 'input'; selector: string; value?: string }>;
}
export interface EssayImageRef {
  storageKey: string;
  filename: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  size: number;
}
export const MAX_QUESTIONS = 50;
export interface Question {
  runtime?: 'python';
  id: string; type: 'CODING' | 'CHOICE' | 'PROGRAM' | 'ESSAY'; titleAr: string; titleEn: string;
  program?: ProgramSpec;
  starter?: SourceFiles; shareStarter?: boolean; checks?: Check[];
  choices?: Array<{ id: string; textAr: string; textEn: string }>;
  correctChoiceId?: string;
  modelAnswer?: string;
  explanationAr?: string;
  explanationEn?: string;
}
export interface Content {
  ide?: IDEMode;
  titleAr: string;
  titleEn: string;
  instructionsAr: string;
  instructionsEn: string;
  timeLimitMinutes?: number;
  shuffleQuestions?: boolean;
  showExplanations?: boolean;
  questions: Question[];
}
export interface Answer { questionId: string; source?: SourceFiles; choiceId?: string; text?: string; image?: EssayImageRef }
export interface CheckResult { questionId: string; correct: boolean; checksPassed: number; checksTotal: number; error?: string }
export const invalid = (): never => { throw new ApiError(400, 'VALIDATION_ERROR', 'Assessment input is invalid.'); };
export function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return invalid();
  return v as Record<string, unknown>;
}
export function text(v: unknown, max = 200): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) return invalid();
  return v.trim();
}
export function key(v: unknown): string {
  const s = text(v, 100); if (!/^[A-Za-z0-9_-]+$/.test(s)) return invalid(); return s;
}
export function files(v: unknown): SourceFiles {
  const o = object(v);
  for (const k of ['html', 'css', 'javascript']) if (typeof o[k] !== 'string' || (o[k] as string).length > 32768) invalid();
  if (o.python !== undefined && (typeof o.python !== 'string' || o.python.length > 32768)) return invalid();
  return { html: o.html as string, css: o.css as string, javascript: o.javascript as string, ...(o.python !== undefined ? { python: o.python as string } : {}) };
}
function check(v: unknown): Check {
  const o = object(v); const type = o.type as CheckType;
  if (!['exists', 'text', 'value', 'attribute', 'style', 'function', 'console'].includes(type)) return invalid();
  const c: Check = { type };
  if (!['function', 'console'].includes(type)) c.selector = text(o.selector, 256);
  if (['attribute', 'style', 'function'].includes(type)) {
    c.name = text(o.name, 100);
    if (!/^[a-zA-Z_$][\w$-]*$/.test(c.name)) return invalid();
    if (type === 'function' && !/^[A-Za-z_$][\w$]*$/.test(c.name)) return invalid();
  }
  if (type !== 'exists') {
    if (o.expected === undefined || JSON.stringify(o.expected).length > 8192) return invalid();
    c.expected = o.expected;
  }
  if (type === 'function') { if (!Array.isArray(o.args) || o.args.length > 10) return invalid(); c.args = o.args; }
  if (o.steps !== undefined) {
    if (!Array.isArray(o.steps) || o.steps.length > 10) return invalid();
    c.steps = o.steps.map((s) => {
      const step = object(s); if (step.action !== 'click' && step.action !== 'input') return invalid();
      return { action: step.action, selector: text(step.selector, 256), ...(step.action === 'input' ? { value: typeof step.value === 'string' && step.value.length <= 2000 ? step.value : invalid() } : {}) };
    });
  }
  return c;
}
export function content(v: unknown): Content {
  const o = object(v);
  const mode = ideMode(o.ide);
  if (!Array.isArray(o.questions) || o.questions.length < 1 || o.questions.length > MAX_QUESTIONS) return invalid();
  const questions = o.questions.map((entry): Question => {
    const q = object(entry); const base = { id: key(q.id), titleAr: text(q.titleAr, 2000), titleEn: text(q.titleEn, 2000), ...(mode === 'python' ? { runtime: 'python' as const } : {}) };
    if (q.type === 'PROGRAM') {
      if (q.shareStarter !== undefined && typeof q.shareStarter !== 'boolean') return invalid();
      return { ...base, type: 'PROGRAM', starter: files(q.starter), shareStarter: q.shareStarter === true, program: programSpec(q.program) };
    }
    if (q.type === 'CODING') {
      if (mode === 'python') return invalid(); // Python uses input/output tests, never browser DOM/function checks.
      if (!Array.isArray(q.checks) || !q.checks.length || q.checks.length > 20) return invalid();
      if (q.shareStarter !== undefined && typeof q.shareStarter !== 'boolean') return invalid();
      return { ...base, type: 'CODING', starter: files(q.starter), shareStarter: q.shareStarter === true, checks: q.checks.map(check) };
    }
    if (q.type === 'ESSAY') {
      if (q.modelAnswer !== undefined && typeof q.modelAnswer !== 'string') return invalid();
      const modelAnswer = typeof q.modelAnswer === 'string' ? q.modelAnswer.trim() : '';
      if (modelAnswer.length > 4000) return invalid();
      return { ...base, type: 'ESSAY', ...(modelAnswer ? { modelAnswer } : {}) };
    }
    if (q.type !== 'CHOICE' || !Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 8) return invalid();
    const choices = q.choices.map((x) => { const c = object(x); return { id: key(c.id), textAr: text(c.textAr, 2000), textEn: text(c.textEn, 2000) }; });
    const correctChoiceId = key(q.correctChoiceId);
    if (new Set(choices.map((x) => x.id)).size !== choices.length || !choices.some((x) => x.id === correctChoiceId)) return invalid();
    if (q.explanationAr !== undefined && typeof q.explanationAr !== 'string') return invalid();
    if (q.explanationEn !== undefined && typeof q.explanationEn !== 'string') return invalid();
    const explanationAr = typeof q.explanationAr === 'string' ? q.explanationAr.trim() : '';
    const explanationEn = typeof q.explanationEn === 'string' ? q.explanationEn.trim() : '';
    if (explanationAr.length > 2000 || explanationEn.length > 2000) return invalid();
    return {
      ...base,
      type: 'CHOICE',
      choices,
      correctChoiceId,
      ...(explanationAr ? { explanationAr } : {}),
      ...(explanationEn ? { explanationEn } : {}),
    };
  });
  if (new Set(questions.map((q) => q.id)).size !== questions.length) return invalid();
  const planned = questions.filter((q) => q.type === 'PROGRAM').reduce((n, q) => n + q.program!.samples.length + (q.program!.generator?.mode === 'integer' ? q.program!.generator.count : 1), 0);
  if (planned > 20) return invalid();
  let timeLimitMinutes: number | undefined;
  if (o.timeLimitMinutes !== undefined && o.timeLimitMinutes !== null) {
    if (typeof o.timeLimitMinutes !== 'number' || !Number.isInteger(o.timeLimitMinutes) || o.timeLimitMinutes < 1 || o.timeLimitMinutes > 300) {
      return invalid();
    }
    timeLimitMinutes = o.timeLimitMinutes;
  }
  if (o.shuffleQuestions !== undefined && typeof o.shuffleQuestions !== 'boolean') return invalid();
  if (o.showExplanations !== undefined && typeof o.showExplanations !== 'boolean') return invalid();
  const c: Content = {
    ...(o.ide !== undefined ? { ide: mode } : {}),
    titleAr: text(o.titleAr),
    titleEn: text(o.titleEn),
    instructionsAr: text(o.instructionsAr, 16000),
    instructionsEn: text(o.instructionsEn, 16000),
    ...(timeLimitMinutes !== undefined ? { timeLimitMinutes } : {}),
    ...(o.shuffleQuestions === true ? { shuffleQuestions: true } : {}),
    ...(o.showExplanations !== undefined ? { showExplanations: o.showExplanations } : {}),
    questions,
  };
  if (Buffer.byteLength(JSON.stringify(c)) > 200_000) return invalid();
  return c;
}
export function publicContent(c: Content): Omit<Content, 'questions'> & { questions: Omit<Question, 'checks' | 'correctChoiceId' | 'modelAnswer' | 'explanationAr' | 'explanationEn'>[] } {
  return { ...c, questions: c.questions.map(({ checks: _checks, correctChoiceId: _correct, modelAnswer: _modelAnswer, explanationAr: _expAr, explanationEn: _expEn, shareStarter, program, ...q }) => {
    const safeProgram = program ? (({ reference: _reference, generator: _generator, tests: _tests, ...safe }) => safe)(program) : undefined;
    const isCode = q.type === 'CODING' || q.type === 'PROGRAM';
    return { ...q, ...(safeProgram ? { program: safeProgram } : {}), ...(isCode ? { starter: shareStarter === true ? q.starter : { html: '', css: '', javascript: '', ...(c.ide === 'python' ? { python: '' } : {}) } } : {}) };
  }) };
}
function essayImageRef(v: unknown, requiredPrefix?: string): EssayImageRef {
  const o = object(v);
  if (typeof o.storageKey !== 'string' || !isValidEssayStorageKey(o.storageKey)) return invalid();
  if (requiredPrefix && !o.storageKey.startsWith(requiredPrefix)) return invalid();
  const filename = text(o.filename, 180);
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) return invalid();
  if (o.mime !== 'image/jpeg' && o.mime !== 'image/png' && o.mime !== 'image/webp') return invalid();
  if (!Number.isInteger(o.size) || (o.size as number) < 1 || (o.size as number) > MAX_ESSAY_IMAGE_BYTES) return invalid();
  return { storageKey: o.storageKey, filename, mime: o.mime, size: o.size as number };
}
export function answers(v: unknown, c: Content, draft = false, essayPrefix?: string): Answer[] {
  if (!Array.isArray(v) || v.length !== c.questions.length) return invalid();
  const out = c.questions.map((q) => {
    const matches = v.filter((x) => object(x).questionId === q.id); if (matches.length !== 1) return invalid();
    const a = object(matches[0]);
    if (q.type === 'ESSAY') {
      const rawText = a.text === undefined ? '' : typeof a.text === 'string' && a.text.length <= 16000 ? a.text.trim() : invalid();
      const image = a.image !== undefined && a.image !== null ? essayImageRef(a.image, essayPrefix) : undefined;
      if (!draft && !rawText && !image) return invalid();
      return { questionId: q.id, ...(rawText ? { text: rawText } : {}), ...(image ? { image } : {}) };
    }
    if (q.type !== 'CHOICE') {
      const source = files(a.source);
      if (q.runtime === 'python' && (typeof source.python !== 'string' || source.html || source.css || source.javascript)) return invalid();
      return { questionId: q.id, source };
    }
    const choiceId = draft && a.choiceId === '' ? '' : key(a.choiceId);
    if (choiceId && !q.choices!.some((choice) => choice.id === choiceId)) return invalid();
    return { questionId: q.id, choiceId };
  });
  if (Buffer.byteLength(JSON.stringify(out)) > 200_000) return invalid();
  return out;
}
