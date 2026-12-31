import { ApiError } from '../identity/errors.js';
import {
  EXAM_CODE_LANGUAGES,
  MAX_EXAM_QUESTIONS,
  validateExamContent,
  type ExamCodeLanguage,
  type ExamContent,
  type ExamQuestion,
} from './contracts.js';

const CHOICE_IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

function fail(message: string): never {
  throw new ApiError(400, 'VALIDATION_ERROR', message);
}

function asRec(v: unknown, label: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(`${label} must be an object.`);
  return v as Record<string, unknown>;
}

function sanitizeId(raw: unknown, idx: number, used: Set<string>): string {
  const cleaned =
    typeof raw === 'string'
      ? raw
          .trim()
          .replace(/[^A-Za-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 90)
      : '';
  const base = cleaned || `q-${idx + 1}`;
  let id = base;
  let n = 2;
  while (used.has(id)) id = `${base.slice(0, 86)}-${n++}`;
  used.add(id);
  return id;
}

function parseCodeSnippet(raw: unknown): { language: ExamCodeLanguage; code: string } | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string' && raw.trim()) {
    return { language: 'javascript', code: raw };
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    const langRaw = typeof o.language === 'string' ? o.language.trim().toLowerCase() : 'javascript';
    const language = EXAM_CODE_LANGUAGES.includes(langRaw as ExamCodeLanguage)
      ? (langRaw as ExamCodeLanguage)
      : 'javascript';
    if (typeof o.code === 'string' && o.code.trim()) {
      return { language, code: o.code };
    }
  }
  return undefined;
}

function parseChoices(rawOptions: unknown, ctx: string) {
  if (!Array.isArray(rawOptions) || rawOptions.length < 2 || rawOptions.length > 8) {
    fail(`${ctx}: choices/options must contain 2..8 items.`);
  }
  return rawOptions.map((opt, i) => {
    if (typeof opt === 'string') {
      const t = opt.trim();
      return { id: CHOICE_IDS[i]!, textAr: t, textEn: t };
    }
    const o = asRec(opt, `${ctx} choice #${i + 1}`);
    const textAr = typeof o.textAr === 'string' ? o.textAr.trim() : typeof o.text === 'string' ? o.text.trim() : '';
    const textEn = typeof o.textEn === 'string' && o.textEn.trim() ? o.textEn.trim() : textAr;
    const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : CHOICE_IDS[i]!;
    return { id, textAr, textEn };
  });
}

export function parseExamJsonImport(rawBody: unknown): ExamContent {
  const rawQuestions = Array.isArray(rawBody)
    ? rawBody
    : (() => {
        const body = asRec(rawBody, 'JSON import payload');
        return Array.isArray(body.questions) ? body.questions : null;
      })();
  if (!rawQuestions || rawQuestions.length < 1 || rawQuestions.length > MAX_EXAM_QUESTIONS) {
    fail(`questions must be an array with 1..${MAX_EXAM_QUESTIONS} items.`);
  }

  const usedIds = new Set<string>();
  const questions: ExamQuestion[] = rawQuestions.map((entry, idx) => {
    const ctx = `Question #${idx + 1}`;
    const q = asRec(entry, ctx);
    const id = sanitizeId(q.id, idx, usedIds);
    const titleAr = String(q.titleAr ?? q.promptAr ?? '').trim();
    const titleEn = String(q.titleEn ?? q.promptEn ?? '').trim() || titleAr;
    const points =
      typeof q.points === 'number' && Number.isInteger(q.points) && q.points >= 1 && q.points <= 100
        ? q.points
        : 1;
    const codeSnippet = parseCodeSnippet(q.codeSnippet ?? q.code);
    const passageAr = typeof q.passageAr === 'string' && q.passageAr.trim() ? q.passageAr.trim() : undefined;
    const passageEn = typeof q.passageEn === 'string' && q.passageEn.trim() ? q.passageEn.trim() : undefined;
    const explanationAr =
      typeof q.explanationAr === 'string' && q.explanationAr.trim() ? q.explanationAr.trim() : undefined;
    const explanationEn =
      typeof q.explanationEn === 'string' && q.explanationEn.trim() ? q.explanationEn.trim() : undefined;

    const base = {
      id,
      titleAr,
      titleEn,
      points,
      ...(passageAr ? { passageAr } : {}),
      ...(passageEn ? { passageEn } : {}),
      ...(codeSnippet ? { codeSnippet } : {}),
      ...(explanationAr ? { explanationAr } : {}),
      ...(explanationEn ? { explanationEn } : {}),
    };

    const rawType = typeof q.type === 'string' ? q.type.trim().toUpperCase() : '';
    const mappedType =
      rawType === 'MCQ' || rawType === 'CHOICE' || (!rawType && (Array.isArray(q.options) || Array.isArray(q.choices)))
        ? 'SINGLE_CHOICE'
        : rawType;

    switch (mappedType) {
      case 'SINGLE_CHOICE': {
        const choices = parseChoices(q.choices ?? q.options, ctx);
        let correctChoiceId = '';
        if (typeof q.correctChoiceId === 'string') {
          correctChoiceId = q.correctChoiceId.trim();
        } else if (typeof q.correctAnswer === 'number' && Number.isInteger(q.correctAnswer)) {
          correctChoiceId = choices[q.correctAnswer]?.id ?? '';
        } else if (typeof q.correctAnswer === 'string') {
          correctChoiceId = q.correctAnswer.trim();
        }
        return { ...base, type: 'SINGLE_CHOICE', choices, correctChoiceId };
      }
      case 'TRUE_FALSE': {
        const boolVal =
          typeof q.correctBool === 'boolean'
            ? q.correctBool
            : typeof q.correctAnswer === 'boolean'
              ? q.correctAnswer
              : undefined;
        return { ...base, type: 'TRUE_FALSE', correctBool: boolVal as boolean };
      }
      case 'MULTI_SELECT': {
        const choices = parseChoices(q.choices ?? q.options, ctx);
        let correctChoiceIds: string[] = [];
        if (Array.isArray(q.correctChoiceIds)) {
          correctChoiceIds = q.correctChoiceIds.map((x) => String(x));
        } else if (Array.isArray(q.correctAnswers)) {
          correctChoiceIds = q.correctAnswers.map((x) =>
            typeof x === 'number' ? (choices[x]?.id ?? '') : String(x),
          );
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
        const acceptedAnswers = Array.isArray(q.acceptedAnswers)
          ? q.acceptedAnswers.map((x) => String(x))
          : typeof q.correctAnswer === 'string'
            ? [q.correctAnswer]
            : [];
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
        const rawItems = Array.isArray(q.items) ? q.items : [];
        const items = rawItems.map((it, i) => {
          if (typeof it === 'string') {
            const t = it.trim();
            return { id: `i${i + 1}`, textAr: t, textEn: t, ...(codeSnippet ? { isCode: true } : {}) };
          }
          const o = asRec(it, `${ctx} ordering item #${i + 1}`);
          const textAr = String(o.textAr ?? o.text ?? '').trim();
          const textEn = String(o.textEn ?? '').trim() || textAr;
          return {
            id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `i${i + 1}`,
            textAr,
            textEn,
            ...(o.isCode === true ? { isCode: true } : {}),
          };
        });
        const correctOrder =
          Array.isArray(q.correctOrder) && q.correctOrder.length
            ? q.correctOrder.map((x) => String(x))
            : items.map((it) => it.id);
        return {
          ...base,
          type: 'ORDERING',
          items,
          correctOrder,
          ...(q.partialCredit === true ? { partialCredit: true } : {}),
        };
      }
      case 'MATCHING': {
        const rawPairs = Array.isArray(q.pairs) ? q.pairs : [];
        const pairs = rawPairs.map((p, i) => {
          const o = asRec(p, `${ctx} pair #${i + 1}`);
          const leftAr = String(o.leftAr ?? o.left ?? '').trim();
          const leftEn = String(o.leftEn ?? '').trim() || leftAr;
          const rightAr = String(o.rightAr ?? o.right ?? '').trim();
          const rightEn = String(o.rightEn ?? '').trim() || rightAr;
          return {
            id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `p${i + 1}`,
            leftAr,
            leftEn,
            rightAr,
            rightEn,
          };
        });
        return {
          ...base,
          type: 'MATCHING',
          pairs,
          partialCredit: q.partialCredit !== false,
        };
      }
      case 'ESSAY': {
        const modelAnswer =
          typeof q.modelAnswer === 'string'
            ? q.modelAnswer.trim()
            : typeof q.correctAnswer === 'string'
              ? q.correctAnswer.trim()
              : undefined;
        return {
          ...base,
          type: 'ESSAY',
          ...(modelAnswer ? { modelAnswer } : {}),
        };
      }
      default:
        fail(`${ctx}: unsupported question type "${rawType}".`);
    }
  });

  return validateExamContent({ questions });
}
