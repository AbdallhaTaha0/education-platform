import type { BadgeTone } from '../../../components/ui/Badge';

export function submissionStateLabel(
  state: string,
  label: (ar: string, en: string) => string,
): string {
  if (state === 'CORRECT') return label('صحيح', 'Correct');
  if (state === 'PENDING_REVIEW') return label('بانتظار المراجعة', 'Pending review');
  if (state === 'INCORRECT') return label('غير صحيح', 'Incorrect');
  if (state === 'ERROR') return label('فشل التصحيح', 'Checking failed');
  return label('جاري التصحيح', 'Checking');
}

export function submissionStateTone(state: string): BadgeTone {
  return state === 'CORRECT' ? 'success' : state === 'INCORRECT' || state === 'ERROR' ? 'error' : 'pending';
}

export function hasEssayAnswers(answers: unknown): boolean {
  return (
    Array.isArray(answers) &&
    answers.some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        ('text' in entry || 'image' in entry),
    )
  );
}
