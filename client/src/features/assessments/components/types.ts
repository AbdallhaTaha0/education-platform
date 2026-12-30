import { EMPTY_SOURCE, type IDEMode, type SourceFiles } from '../../ide/types';
import type { ExamCodeSnippet } from '../../exams/types';
import { newProgram, type ProgramSettingsValue } from '../ProgramSettings';

export interface Check {
  type: string;
  selector?: string;
  name?: string;
  expected?: unknown;
  args?: unknown[];
  steps?: Array<{ action: string; selector: string; value?: string }>;
}

export interface ChoiceOption {
  id: string;
  textAr: string;
  textEn: string;
}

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

export type AdminQuestionType =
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
  type: AdminQuestionType;
  program?: ProgramSettingsValue;
  titleAr: string;
  titleEn: string;
  passageAr?: string;
  passageEn?: string;
  codeSnippet?: ExamCodeSnippet;
  starter?: SourceFiles;
  shareStarter?: boolean;
  checks?: Check[];
  choices?: ChoiceOption[];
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

export interface Content {
  ide?: IDEMode;
  titleAr: string;
  titleEn: string;
  instructionsAr: string;
  instructionsEn: string;
  questions: Question[];
}

export interface Entry {
  id: string;
  lessonId: string;
  kind: string;
  required: boolean;
  draftRequired: boolean | null;
  status: string;
  content: Content;
  version: number;
}

export interface TransitionFeedback {
  id: string;
  message: string;
  kind: 'success' | 'error';
}

export const newQuestion = (
  type: 'CODING' | 'PROGRAM' = 'PROGRAM',
  mode: IDEMode = 'javascript',
): Question => ({
  id: crypto.randomUUID(),
  type,
  titleAr: '',
  titleEn: '',
  starter: {
    ...EMPTY_SOURCE,
    javascript: '',
    ...(mode === 'python' ? { python: '' } : {}),
  },
  shareStarter: false,
  ...(type === 'PROGRAM'
    ? { program: newProgram(mode) }
    : {
        checks:
          mode === 'web'
            ? [{ type: 'exists', selector: '#result' }]
            : [{ type: 'console', expected: '' }],
      }),
});

export function revisionSnapshot(entry: Entry): string {
  return JSON.stringify({
    content: entry.content,
    required: entry.draftRequired ?? entry.required,
    kind: entry.kind,
  });
}
