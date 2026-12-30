import type { SourceFiles } from '../../ide/types';
import type { ExamCodeSnippet } from '../../exams/types';

export interface EssayImageRef {
  storageKey: string;
  filename: string;
  mime: string;
  size: number;
}

export type AssessmentQuestionType =
  | 'CODING'
  | 'CHOICE'
  | 'TRUE_FALSE'
  | 'MULTI_SELECT'
  | 'SHORT_ANSWER'
  | 'ORDERING'
  | 'MATCHING'
  | 'PROGRAM'
  | 'ESSAY';

export interface Question {
  id: string;
  type: AssessmentQuestionType;
  program?: {
    inputAr: string;
    inputEn: string;
    outputAr: string;
    outputEn: string;
    comparison: string;
    samples: Array<{ input: string; output: string }>;
  };
  titleAr: string;
  titleEn: string;
  passageAr?: string;
  passageEn?: string;
  codeSnippet?: ExamCodeSnippet;
  starter?: SourceFiles;
  choices?: Array<{ id: string; textAr: string; textEn: string }>;
  items?: Array<{ id: string; textAr: string; textEn: string; isCode?: boolean }>;
  leftItems?: Array<{ id: string; textAr: string; textEn: string }>;
  rightItems?: Array<{ id: string; textAr: string; textEn: string }>;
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

export interface Result {
  id: string;
  state: string;
  result: {
    error?: string;
    feedback?: string;
    pendingReview?: boolean;
    scorePercent?: number;
    timedOut?: boolean;
    questions?: Array<{
      questionId: string;
      correct: boolean;
      checksPassed: number;
      checksTotal: number;
      explanationAr?: string;
      explanationEn?: string;
    }>;
  } | null;
}

export interface Assessment {
  id: string;
  version: number;
  lessonId: string;
  courseId: string;
  required: boolean;
  passed: boolean;
  startedAt?: string | null;
  deadlineAt?: string | null;
  content: {
    ide?: import('../../ide/types').IDEMode;
    titleAr: string;
    titleEn: string;
    instructionsAr: string;
    instructionsEn: string;
    timeLimitMinutes?: number;
    shuffleQuestions?: boolean;
    showExplanations?: boolean;
    questions: Question[];
  };
  draft: { revision: number; content: Answer[] } | null;
  latestSubmission?: (Result & { createdAt: string; answers?: Answer[] }) | null;
}

export interface PendingSnapshot {
  submissionId: string;
  answers: Answer[];
  previews: Record<string, string>;
}

export interface HistoryEntry {
  id: string;
  state: string;
  createdAt: string;
}

export function isQuestionAnswered(q: Question, a: Answer | undefined): boolean {
  if (!a) return false;
  switch (q.type) {
    case 'ESSAY':
      return Boolean(a.text?.trim() || a.image);
    case 'CODING':
    case 'PROGRAM':
      return Boolean(
        a.source &&
          (a.source.html?.trim() ||
            a.source.css?.trim() ||
            a.source.javascript?.trim() ||
            a.source.python?.trim()),
      );
    case 'CHOICE':
      return Boolean(a.choiceId);
    case 'TRUE_FALSE':
      return typeof a.boolValue === 'boolean';
    case 'MULTI_SELECT':
      return Array.isArray(a.choiceIds) && a.choiceIds.length > 0;
    case 'SHORT_ANSWER':
      return Boolean(a.text?.trim());
    case 'ORDERING':
      return Boolean(q.items?.length && a.orderedIds?.length === q.items.length);
    case 'MATCHING': {
      const needed = q.leftItems?.length ?? 0;
      const filled = Object.values(a.matches ?? {}).filter(Boolean).length;
      return needed > 0 && filled === needed;
    }
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      const idx = value.indexOf(',');
      resolve(idx >= 0 ? value.slice(idx + 1) : value);
    };
    reader.onerror = () => reject(new Error('READ_FAILED'));
    reader.readAsDataURL(file);
  });
}
