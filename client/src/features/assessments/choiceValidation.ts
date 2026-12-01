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
