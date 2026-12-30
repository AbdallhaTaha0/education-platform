import {
  computeExamTotalPoints,
  matchingRightToken,
  type ExamAnswer,
  type ExamContent,
  type ExamQuestion,
  type ExamQuestionType,
} from './contracts.js';

export interface QuestionGradeResult {
  questionId: string;
  type: ExamQuestionType;
  maxPoints: number;
  earnedPoints: number | null; // null while ESSAY is awaiting Admin review
  correct: boolean;
  pendingReview?: boolean;
  correctAnswer?: unknown;
  explanationAr?: string;
  explanationEn?: string;
  feedbackAr?: string;
  feedbackEn?: string;
}

export interface ExamGradeResult {
  totalPoints: number;
  earnedPoints: number;
  scorePercent: number;
  passed: boolean;
  hasPendingEssay: boolean;
  questions: QuestionGradeResult[];
}

export interface EssayReviewItem {
  questionId: string;
  earnedPoints: number;
  feedbackAr?: string;
  feedbackEn?: string;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Normalizes Arabic-Indic (`٠-٩`) and Persian (`۰-۹`) digits to ASCII `0-9`. */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeAnswerText(
  raw: string,
  opts: { caseSensitive?: boolean; trimWhitespace?: boolean; normalizeArabicDigits?: boolean } = {},
): string {
  let out = raw;
  if (opts.normalizeArabicDigits !== false) {
    out = normalizeDigits(out);
  }
  if (opts.trimWhitespace !== false) {
    out = out.trim().replace(/\s+/g, ' ');
  }
  if (!opts.caseSensitive) {
    out = out.toLowerCase();
  }
  return out;
}

function correctAnswerForQuestion(q: ExamQuestion, seed: string): unknown {
  switch (q.type) {
    case 'SINGLE_CHOICE':
      return q.correctChoiceId;
    case 'TRUE_FALSE':
      return q.correctBool;
    case 'MULTI_SELECT':
      return q.correctChoiceIds;
    case 'SHORT_ANSWER':
      return q.acceptedAnswers;
    case 'ORDERING':
      return q.correctOrder;
    case 'MATCHING': {
      const map: Record<string, string> = {};
      for (const p of q.pairs) {
        map[p.id] = matchingRightToken(seed, q.id, p.id);
      }
      return map;
    }
    case 'ESSAY':
      return q.modelAnswer ?? null;
  }
}

export function gradeExamAttempt(
  content: ExamContent,
  answers: ExamAnswer[],
  seed: string,
  passingScorePercent: number,
): ExamGradeResult {
  const byId = new Map(answers.map((a) => [a.questionId, a]));
  const totalPoints = computeExamTotalPoints(content);
  let earnedSum = 0;
  let hasPendingEssay = false;

  const questions: QuestionGradeResult[] = content.questions.map((q) => {
    const a = byId.get(q.id);
    const maxPoints = q.points ?? 1;
    const baseFeedback = {
      ...(q.explanationAr ? { explanationAr: q.explanationAr } : {}),
      ...(q.explanationEn ? { explanationEn: q.explanationEn } : {}),
    };

    switch (q.type) {
      case 'SINGLE_CHOICE': {
        const correct = Boolean(a?.choiceId && a.choiceId === q.correctChoiceId);
        const earned = correct ? maxPoints : 0;
        earnedSum += earned;
        return {
          questionId: q.id,
          type: q.type,
          maxPoints,
          earnedPoints: earned,
          correct,
          correctAnswer: correctAnswerForQuestion(q, seed),
          ...baseFeedback,
        };
      }
      case 'TRUE_FALSE': {
        const correct = typeof a?.boolValue === 'boolean' && a.boolValue === q.correctBool;
        const earned = correct ? maxPoints : 0;
        earnedSum += earned;
        return {
          questionId: q.id,
          type: q.type,
          maxPoints,
          earnedPoints: earned,
          correct,
          correctAnswer: correctAnswerForQuestion(q, seed),
          ...baseFeedback,
        };
      }
      case 'MULTI_SELECT': {
        const selected = new Set(a?.choiceIds ?? []);
        const expected = new Set(q.correctChoiceIds);
        let correctSelected = 0;
        let wrongSelected = 0;
        for (const id of selected) {
          if (expected.has(id)) correctSelected++;
          else wrongSelected++;
        }
        const exact = correctSelected === expected.size && wrongSelected === 0;
        let earned = exact ? maxPoints : 0;
        if (!exact && q.partialCredit && expected.size > 0) {
          const ratio = Math.max(0, (correctSelected - wrongSelected) / expected.size);
          earned = round2(maxPoints * ratio);
        }
        earnedSum += earned;
        return {
          questionId: q.id,
          type: q.type,
          maxPoints,
          earnedPoints: earned,
          correct: exact,
          correctAnswer: correctAnswerForQuestion(q, seed),
          ...baseFeedback,
        };
      }
      case 'SHORT_ANSWER': {
        const opts = {
          caseSensitive: q.caseSensitive === true,
          trimWhitespace: q.trimWhitespace !== false,
          normalizeArabicDigits: q.normalizeArabicDigits !== false,
        };
        const submittedNorm = normalizeAnswerText(a?.text ?? '', opts);
        const correct =
          submittedNorm.length > 0 &&
          q.acceptedAnswers.some((acc) => normalizeAnswerText(acc, opts) === submittedNorm);
        const earned = correct ? maxPoints : 0;
        earnedSum += earned;
        return {
          questionId: q.id,
          type: q.type,
          maxPoints,
          earnedPoints: earned,
          correct,
          correctAnswer: correctAnswerForQuestion(q, seed),
          ...baseFeedback,
        };
      }
      case 'ORDERING': {
        const submitted = a?.orderedIds ?? [];
        const expected = q.correctOrder;
        let matches = 0;
        for (let i = 0; i < expected.length; i++) {
          if (submitted[i] === expected[i]) matches++;
        }
        const exact = submitted.length === expected.length && matches === expected.length;
        let earned = exact ? maxPoints : 0;
        if (!exact && q.partialCredit && expected.length > 0) {
          earned = round2((maxPoints * matches) / expected.length);
        }
        earnedSum += earned;
        return {
          questionId: q.id,
          type: q.type,
          maxPoints,
          earnedPoints: earned,
          correct: exact,
          correctAnswer: correctAnswerForQuestion(q, seed),
          ...baseFeedback,
        };
      }
      case 'MATCHING': {
        const submitted = a?.matches ?? {};
        let matches = 0;
        for (const p of q.pairs) {
          const expectedToken = matchingRightToken(seed, q.id, p.id);
          if (submitted[p.id] === expectedToken) matches++;
        }
        const exact = matches === q.pairs.length;
        let earned = exact ? maxPoints : 0;
        if (!exact && q.partialCredit !== false && q.pairs.length > 0) {
          earned = round2((maxPoints * matches) / q.pairs.length);
        }
        earnedSum += earned;
        return {
          questionId: q.id,
          type: q.type,
          maxPoints,
          earnedPoints: earned,
          correct: exact,
          correctAnswer: correctAnswerForQuestion(q, seed),
          ...baseFeedback,
        };
      }
      case 'ESSAY': {
        hasPendingEssay = true;
        return {
          questionId: q.id,
          type: q.type,
          maxPoints,
          earnedPoints: null,
          correct: false,
          pendingReview: true,
          correctAnswer: correctAnswerForQuestion(q, seed),
          ...baseFeedback,
        };
      }
    }
  });

  const earnedPoints = round2(earnedSum);
  const scorePercent = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
  const passed = !hasPendingEssay && scorePercent >= passingScorePercent;

  return {
    totalPoints,
    earnedPoints,
    scorePercent,
    passed,
    hasPendingEssay,
    questions,
  };
}

export function applyEssayReviews(
  existing: ExamGradeResult,
  content: ExamContent,
  passingScorePercent: number,
  reviews: EssayReviewItem[],
): ExamGradeResult {
  const byReviewId = new Map(reviews.map((r) => [r.questionId, r]));
  const questionMeta = new Map(content.questions.map((q) => [q.id, q]));

  const updatedQuestions: QuestionGradeResult[] = existing.questions.map((qr) => {
    const rev = byReviewId.get(qr.questionId);
    const meta = questionMeta.get(qr.questionId);
    if (!rev || !meta || meta.type !== 'ESSAY') return qr;

    const maxPoints = meta.points ?? qr.maxPoints;
    const clamped = round2(Math.min(maxPoints, Math.max(0, rev.earnedPoints)));
    const next: QuestionGradeResult = {
      ...qr,
      maxPoints,
      earnedPoints: clamped,
      correct: clamped >= maxPoints * 0.5 && clamped > 0,
      pendingReview: false,
    };
    if (rev.feedbackAr !== undefined) next.feedbackAr = rev.feedbackAr.trim();
    if (rev.feedbackEn !== undefined) next.feedbackEn = rev.feedbackEn.trim();
    return next;
  });

  const hasPendingEssay = updatedQuestions.some((q) => q.pendingReview === true);
  const totalPoints = updatedQuestions.reduce((sum, q) => sum + q.maxPoints, 0);
  const earnedPoints = round2(
    updatedQuestions.reduce((sum, q) => sum + (typeof q.earnedPoints === 'number' ? q.earnedPoints : 0), 0),
  );
  const scorePercent = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
  const passed = !hasPendingEssay && scorePercent >= passingScorePercent;

  return {
    totalPoints,
    earnedPoints,
    scorePercent,
    passed,
    hasPendingEssay,
    questions: updatedQuestions,
  };
}

export function redactResultForStudent(
  result: ExamGradeResult | null,
  opts: { released: boolean; showCorrectAnswers: boolean; showExplanations: boolean },
): ExamGradeResult | null {
  if (!result || !opts.released) return null;
  return {
    ...result,
    questions: result.questions.map((q) => {
      const copy: QuestionGradeResult = {
        questionId: q.questionId,
        type: q.type,
        maxPoints: q.maxPoints,
        earnedPoints: q.earnedPoints,
        correct: q.correct,
        ...(q.pendingReview ? { pendingReview: true } : {}),
        ...(q.feedbackAr ? { feedbackAr: q.feedbackAr } : {}),
        ...(q.feedbackEn ? { feedbackEn: q.feedbackEn } : {}),
      };
      if (opts.showCorrectAnswers && q.correctAnswer !== undefined) {
        copy.correctAnswer = q.correctAnswer;
      }
      if (opts.showExplanations) {
        if (q.explanationAr) copy.explanationAr = q.explanationAr;
        if (q.explanationEn) copy.explanationEn = q.explanationEn;
      }
      return copy;
    }),
  };
}
