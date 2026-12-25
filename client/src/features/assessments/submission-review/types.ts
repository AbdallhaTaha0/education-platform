export interface ReviewClaim {
  adminId: string;
  adminName: string;
  expiresAt: string;
}
export interface ReviewConflictState {
  pendingDecision: 'CORRECT' | 'INCORRECT';
  reviewVersion: number;
  state: string;
  reviewedByName?: string;
  feedback?: string;
}
export interface Summary {
  id: string;
  state: string;
  reviewVersion: number;
  reviewClaim: ReviewClaim | null;
  createdAt: string;
  student: { displayName: string; email: string | null };
  version: { version: number };
}
export interface Page {
  submissions: Summary[];
  nextCursor: string | null;
}
export interface Detail extends Summary {
  answers: unknown;
  result: unknown;
  version: {
    version: number;
    content?: {
      questions?: Array<{
        id: string;
        type?: string;
        titleAr?: string;
        titleEn?: string;
        modelAnswer?: string;
      }>;
    };
  };
}

export function filterAndSortSubmissions(
  submissions: readonly Summary[] | undefined,
  search: string,
  result: string,
): Summary[] {
  const query = search.toLowerCase();
  return (
    submissions?.filter(
      (s) =>
        (!search ||
          `${s.student.displayName} ${s.student.email ?? ''}`.toLowerCase().includes(query)) &&
        (!result || s.state === result),
    ) ?? []
  )
    .slice()
    .sort((a, b) => (a.state === 'PENDING_REVIEW' ? 0 : 1) - (b.state === 'PENDING_REVIEW' ? 0 : 1));
}

