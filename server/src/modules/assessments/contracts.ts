import { createHash } from 'node:crypto';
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
export type CodeLanguage = 'javascript' | 'python' | 'html' | 'css' | 'sql' | 'pseudocode' | 'text';
export interface CodeSnippet {
  language: CodeLanguage;
  code: string;
}
export type QuestionType =
  | 'CODING'
  | 'CHOICE'
  | 'TRUE_FALSE'
  | 'MULTI_SELECT'
  | 'SHORT_ANSWER'
  | 'ORDERING'
  | 'MATCHING'
  | 'PROGRAM'
  | 'ESSAY';
export const MAX_QUESTIONS = 50;
export interface OrderingItem {
  id: string;
  textAr: string;
  textEn: string;
  isCode?: boolean;
}
export interface MatchingPair {
  id: string;
  leftAr: string;
  leftEn: string;
  rightAr: string;
  rightEn: string;
}
export interface Question {
  runtime?: 'python';
  id: string;
  type: QuestionType;
  titleAr: string;
  titleEn: string;
  passageAr?: string;
  passageEn?: string;
  codeSnippet?: CodeSnippet;
  program?: ProgramSpec;
  starter?: SourceFiles;
  shareStarter?: boolean;
  checks?: Check[];
  choices?: Array<{ id: string; textAr: string; textEn: string }>;
  correctChoiceId?: string;
  correctChoiceIds?: string[];
  correctBool?: boolean;
  acceptedAnswers?: string[];
  caseSensitive?: boolean;
  normalizeArabicDigits?: boolean;
  items?: OrderingItem[];
  correctOrder?: string[];
  pairs?: MatchingPair[];
  partialCredit?: boolean;
  modelAnswer?: string;
  explanationAr?: string;
  explanationEn?: string;
}
export interface PublicQuestion
  extends Omit<
    Question,
    | 'checks'
    | 'correctChoiceId'
    | 'correctChoiceIds'
    | 'correctBool'
    | 'acceptedAnswers'
    | 'correctOrder'
    | 'pairs'
    | 'modelAnswer'
    | 'explanationAr'
    | 'explanationEn'
    | 'shareStarter'
    | 'program'
  > {
  program?: Omit<ProgramSpec, 'reference' | 'generator' | 'tests'>;
  leftItems?: Array<{ id: string; textAr: string; textEn: string }>;
  rightItems?: Array<{ id: string; textAr: string; textEn: string }>;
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
export interface Answer {
  questionId: string;
  source?: SourceFiles;
  choiceId?: string;
  choiceIds?: string[];
  boolValue?: boolean;
  text?: string;
  orderedIds?: string[];
  matches?: Record<string, string>;
  image?: EssayImageRef;
}
export interface CheckResult { questionId: string; correct: boolean; checksPassed: number; checksTotal: number; error?: string }

export const OBJECTIVE_QUESTION_TYPES: ReadonlySet<QuestionType> = new Set([
  'CHOICE',
  'TRUE_FALSE',
  'MULTI_SELECT',
  'SHORT_ANSWER',
  'ORDERING',
  'MATCHING',
]);

const CODE_LANGUAGES: ReadonlySet<string> = new Set([
  'javascript',
  'python',
  'html',
  'css',
  'sql',
  'pseudocode',
  'text',
]);

export function deterministicShuffle<T extends { id: string }>(items: readonly T[], seed: string): T[] {
  return [...items].sort((a, b) => {
    const ha = createHash('sha256').update(`${seed}:${a.id}`).digest('hex');
    const hb = createHash('sha256').update(`${seed}:${b.id}`).digest('hex');
    return ha < hb ? -1 : ha > hb ? 1 : 0;
  });
}

export function matchingRightToken(seed: string, pairId: string): string {
  return createHash('sha256').update(`match:${seed}:${pairId}`).digest('hex').slice(0, 12);
}

export const invalid = (): never => { throw new ApiError(400, 'VALIDATION_ERROR', 'Assessment input is invalid.'); };
export function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return invalid();
  return v as Record<string, unknown>;
}
export function text(v: unknown, max = 200): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) return invalid();
  return v.trim();
}
function optionalTrimmed(v: unknown, max: number): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') return invalid();
  const s = v.trim();
  if (!s) return undefined;
  if (s.length > max) return invalid();
  return s;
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
function parseCodeSnippet(v: unknown): CodeSnippet | undefined {
  if (v === undefined || v === null) return undefined;
  const o = object(v);
  const lang = typeof o.language === 'string' ? o.language : 'text';
  if (!CODE_LANGUAGES.has(lang)) return invalid();
  if (typeof o.code !== 'string' || o.code.length > 12_000) return invalid();
  if (!o.code.trim()) return undefined;
  return { language: lang as CodeLanguage, code: o.code };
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
function parseChoices(raw: unknown): Array<{ id: string; textAr: string; textEn: string }> {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 8) return invalid();
  const choices = raw.map((x) => {
    const c = object(x);
    return { id: key(c.id), textAr: text(c.textAr, 2000), textEn: text(c.textEn, 2000) };
  });
  if (new Set(choices.map((x) => x.id)).size !== choices.length) return invalid();
  return choices;
}
export function content(v: unknown): Content {
  const o = object(v);
  const mode = ideMode(o.ide);
  if (!Array.isArray(o.questions) || o.questions.length < 1 || o.questions.length > MAX_QUESTIONS) return invalid();
  const questions = o.questions.map((entry): Question => {
    const q = object(entry);
    const passageAr = optionalTrimmed(q.passageAr, 6000);
    const passageEn = optionalTrimmed(q.passageEn, 6000);
    const codeSnippet = parseCodeSnippet(q.codeSnippet);
    const explanationAr = optionalTrimmed(q.explanationAr, 2000);
    const explanationEn = optionalTrimmed(q.explanationEn, 2000);
    const base = {
      id: key(q.id),
      titleAr: text(q.titleAr, 2000),
      titleEn: text(q.titleEn, 2000),
      ...(mode === 'python' ? { runtime: 'python' as const } : {}),
      ...(passageAr ? { passageAr } : {}),
      ...(passageEn ? { passageEn } : {}),
      ...(codeSnippet ? { codeSnippet } : {}),
      ...(explanationAr ? { explanationAr } : {}),
      ...(explanationEn ? { explanationEn } : {}),
    };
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
      const modelAnswer = optionalTrimmed(q.modelAnswer, 4000);
      return { ...base, type: 'ESSAY', ...(modelAnswer ? { modelAnswer } : {}) };
    }
    if (q.type === 'TRUE_FALSE') {
      if (typeof q.correctBool !== 'boolean') return invalid();
      return { ...base, type: 'TRUE_FALSE', correctBool: q.correctBool };
    }
    if (q.type === 'MULTI_SELECT') {
      const choices = parseChoices(q.choices);
      if (!Array.isArray(q.correctChoiceIds) || q.correctChoiceIds.length < 1) return invalid();
      const ids = [...new Set(q.correctChoiceIds.map((x) => key(x)))];
      if (!ids.every((id) => choices.some((c) => c.id === id))) return invalid();
      return {
        ...base,
        type: 'MULTI_SELECT',
        choices,
        correctChoiceIds: ids,
        ...(typeof q.partialCredit === 'boolean' ? { partialCredit: q.partialCredit } : {}),
      };
    }
    if (q.type === 'SHORT_ANSWER') {
      if (!Array.isArray(q.acceptedAnswers) || q.acceptedAnswers.length < 1 || q.acceptedAnswers.length > 20) return invalid();
      const acceptedAnswers = q.acceptedAnswers.map((a) => text(a, 500));
      return {
        ...base,
        type: 'SHORT_ANSWER',
        acceptedAnswers,
        caseSensitive: q.caseSensitive === true,
        normalizeArabicDigits: q.normalizeArabicDigits !== false,
      };
    }
    if (q.type === 'ORDERING') {
      if (!Array.isArray(q.items) || q.items.length < 2 || q.items.length > 12) return invalid();
      const items: OrderingItem[] = q.items.map((x) => {
        const it = object(x);
        return {
          id: key(it.id),
          textAr: text(it.textAr, 1000),
          textEn: text(it.textEn, 1000),
          ...(it.isCode === true ? { isCode: true } : {}),
        };
      });
      if (new Set(items.map((i) => i.id)).size !== items.length) return invalid();
      const rawOrder = Array.isArray(q.correctOrder) ? q.correctOrder.map((x) => key(x)) : items.map((i) => i.id);
      if (rawOrder.length !== items.length || new Set(rawOrder).size !== items.length || !rawOrder.every((id) => items.some((i) => i.id === id))) {
        return invalid();
      }
      return {
        ...base,
        type: 'ORDERING',
        items,
        correctOrder: rawOrder,
        ...(typeof q.partialCredit === 'boolean' ? { partialCredit: q.partialCredit } : {}),
      };
    }
    if (q.type === 'MATCHING') {
      if (!Array.isArray(q.pairs) || q.pairs.length < 2 || q.pairs.length > 10) return invalid();
      const pairs: MatchingPair[] = q.pairs.map((x) => {
        const p = object(x);
        return {
          id: key(p.id),
          leftAr: text(p.leftAr, 1000),
          leftEn: text(p.leftEn, 1000),
          rightAr: text(p.rightAr, 1000),
          rightEn: text(p.rightEn, 1000),
        };
      });
      if (new Set(pairs.map((p) => p.id)).size !== pairs.length) return invalid();
      return {
        ...base,
        type: 'MATCHING',
        pairs,
        ...(typeof q.partialCredit === 'boolean' ? { partialCredit: q.partialCredit } : {}),
      };
    }
    if (q.type !== 'CHOICE') return invalid();
    const choices = parseChoices(q.choices);
    const correctChoiceId = key(q.correctChoiceId);
    if (!choices.some((x) => x.id === correctChoiceId)) return invalid();
    return {
      ...base,
      type: 'CHOICE',
      choices,
      correctChoiceId,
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

export function publicContent(c: Content, seed = 'public'): Omit<Content, 'questions'> & { questions: PublicQuestion[] } {
  return {
    ...c,
    questions: c.questions.map((raw): PublicQuestion => {
      const {
        checks: _checks,
        correctChoiceId: _correct,
        correctChoiceIds: _correctIds,
        correctBool: _bool,
        acceptedAnswers: _accepted,
        correctOrder: _order,
        pairs,
        items,
        modelAnswer: _modelAnswer,
        explanationAr: _expAr,
        explanationEn: _expEn,
        shareStarter,
        program,
        ...q
      } = raw;
      const safeProgram = program
        ? (({ reference: _reference, generator: _generator, tests: _tests, ...safe }) => safe)(program)
        : undefined;
      const isCode = q.type === 'CODING' || q.type === 'PROGRAM';
      const qSeed = `${seed}:${q.id}`;
      const safeItems = q.type === 'ORDERING' && items ? deterministicShuffle(items, qSeed) : undefined;
      const safeLeft =
        q.type === 'MATCHING' && pairs
          ? pairs.map((p) => ({ id: p.id, textAr: p.leftAr, textEn: p.leftEn }))
          : undefined;
      const safeRight =
        q.type === 'MATCHING' && pairs
          ? deterministicShuffle(
              pairs.map((p) => ({ id: matchingRightToken(qSeed, p.id), textAr: p.rightAr, textEn: p.rightEn })),
              `${qSeed}:right`,
            )
          : undefined;
      return {
        ...q,
        ...(safeProgram ? { program: safeProgram } : {}),
        ...(safeItems ? { items: safeItems } : {}),
        ...(safeLeft ? { leftItems: safeLeft } : {}),
        ...(safeRight ? { rightItems: safeRight } : {}),
        ...(isCode
          ? {
              starter:
                shareStarter === true
                  ? q.starter
                  : { html: '', css: '', javascript: '', ...(c.ide === 'python' ? { python: '' } : {}) },
            }
          : {}),
      };
    }),
  };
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

export function answers(v: unknown, c: Content, draft = false, essayPrefix?: string, seed = 'public'): Answer[] {
  if (!Array.isArray(v) || v.length !== c.questions.length) return invalid();
  const out = c.questions.map((q): Answer => {
    const matches = v.filter((x) => object(x).questionId === q.id);
    if (matches.length !== 1) return invalid();
    const a = object(matches[0]);
    if (q.type === 'ESSAY') {
      const rawText = a.text === undefined ? '' : typeof a.text === 'string' && a.text.length <= 16000 ? a.text.trim() : invalid();
      const image = a.image !== undefined && a.image !== null ? essayImageRef(a.image, essayPrefix) : undefined;
      if (!draft && !rawText && !image) return invalid();
      return { questionId: q.id, ...(rawText ? { text: rawText } : {}), ...(image ? { image } : {}) };
    }
    if (q.type === 'TRUE_FALSE') {
      if (a.boolValue === undefined || a.boolValue === null) {
        if (!draft) return invalid();
        return { questionId: q.id };
      }
      if (typeof a.boolValue !== 'boolean') return invalid();
      return { questionId: q.id, boolValue: a.boolValue };
    }
    if (q.type === 'MULTI_SELECT') {
      if (a.choiceIds === undefined || a.choiceIds === null) {
        if (!draft) return invalid();
        return { questionId: q.id, choiceIds: [] };
      }
      if (!Array.isArray(a.choiceIds)) return invalid();
      const ids = [...new Set(a.choiceIds.map((x) => key(x)))];
      if (!ids.every((id) => q.choices?.some((ch) => ch.id === id))) return invalid();
      if (!draft && ids.length === 0) return invalid();
      return { questionId: q.id, choiceIds: ids };
    }
    if (q.type === 'SHORT_ANSWER') {
      const rawText = a.text === undefined ? '' : typeof a.text === 'string' && a.text.length <= 500 ? a.text.trim() : invalid();
      if (!draft && !rawText) return invalid();
      return { questionId: q.id, text: rawText };
    }
    if (q.type === 'ORDERING') {
      const validIds = q.items?.map((i) => i.id) ?? [];
      if (a.orderedIds === undefined || a.orderedIds === null) {
        if (!draft) return invalid();
        return { questionId: q.id };
      }
      if (!Array.isArray(a.orderedIds)) return invalid();
      const ord = a.orderedIds.map((x) => key(x));
      if (ord.length !== validIds.length || new Set(ord).size !== validIds.length || !ord.every((id) => validIds.includes(id))) {
        return invalid();
      }
      return { questionId: q.id, orderedIds: ord };
    }
    if (q.type === 'MATCHING') {
      const pairs = q.pairs ?? [];
      const qSeed = `${seed}:${q.id}`;
      const validRightTokens = new Set(pairs.map((p) => matchingRightToken(qSeed, p.id)));
      const validLeftIds = new Set(pairs.map((p) => p.id));
      if (a.matches === undefined || a.matches === null) {
        if (!draft) return invalid();
        return { questionId: q.id, matches: {} };
      }
      const rawMap = object(a.matches);
      const cleaned: Record<string, string> = {};
      for (const [leftId, rightToken] of Object.entries(rawMap)) {
        if (!validLeftIds.has(leftId)) return invalid();
        if (typeof rightToken !== 'string') return invalid();
        if (!rightToken) continue;
        if (!validRightTokens.has(rightToken)) return invalid();
        cleaned[leftId] = rightToken;
      }
      if (!draft && Object.keys(cleaned).length !== pairs.length) return invalid();
      return { questionId: q.id, matches: cleaned };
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
