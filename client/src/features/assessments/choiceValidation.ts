export function unansweredChoices(
  questions: ReadonlyArray<{ id: string; type: string; choices?: ReadonlyArray<{ id: string }> }>,
  answers: ReadonlyArray<{ questionId: string; choiceId?: string }>,
): string[] {
  return questions
    .filter((question) => {
      if (question.type !== 'CHOICE') return false;
      const selected = answers.find((answer) => answer.questionId === question.id)?.choiceId;
      return !selected || !question.choices?.some((choice) => choice.id === selected);
    })
    .map((question) => question.id);
}

export function unansweredObjective(
  questions: ReadonlyArray<{
    id: string;
    type: string;
    choices?: ReadonlyArray<{ id: string }>;
    items?: ReadonlyArray<{ id: string }>;
    leftItems?: ReadonlyArray<{ id: string }>;
  }>,
  answers: ReadonlyArray<{
    questionId: string;
    choiceId?: string;
    choiceIds?: string[];
    boolValue?: boolean;
    text?: string;
    orderedIds?: string[];
    matches?: Record<string, string>;
  }>,
): string[] {
  return questions
    .filter((question) => {
      const answer = answers.find((entry) => entry.questionId === question.id);
      switch (question.type) {
        case 'CHOICE':
          return !answer?.choiceId || !question.choices?.some((choice) => choice.id === answer.choiceId);
        case 'TRUE_FALSE':
          return typeof answer?.boolValue !== 'boolean';
        case 'MULTI_SELECT':
          return !Array.isArray(answer?.choiceIds) || answer.choiceIds.length === 0;
        case 'SHORT_ANSWER':
          return !answer?.text?.trim();
        case 'ORDERING':
          return !question.items?.length || answer?.orderedIds?.length !== question.items.length;
        case 'MATCHING': {
          const needed = question.leftItems?.length ?? 0;
          const filled = Object.values(answer?.matches ?? {}).filter(Boolean).length;
          return needed === 0 || filled !== needed;
        }
        default:
          return false;
      }
    })
    .map((question) => question.id);
}

export function unansweredEssays(
  questions: ReadonlyArray<{ id: string; type: string }>,
  answers: ReadonlyArray<{ questionId: string; text?: string; image?: { storageKey: string } }>,
): string[] {
  return questions
    .filter((question) => {
      if (question.type !== 'ESSAY') return false;
      const answer = answers.find((entry) => entry.questionId === question.id);
      return !answer?.text?.trim() && !answer?.image?.storageKey;
    })
    .map((question) => question.id);
}
