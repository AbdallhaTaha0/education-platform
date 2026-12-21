import type { PrismaClient } from '@prisma/client';

export type CanonicalGrade = 'FIRST_SECONDARY' | 'SECOND_SECONDARY';
export type StudentSchoolYear = 'SECONDARY_1' | 'SECONDARY_2';

export type GradeMismatchResult =
  | { mismatch: false }
  | { mismatch: true; studentGrade: CanonicalGrade; targetGrade: CanonicalGrade };

/**
 * Normalize StudentProfile.schoolYear (`SECONDARY_1` | `SECONDARY_2`) and
 * Course/CoursePackage.grade (`FIRST_SECONDARY` | `SECOND_SECONDARY`) into
 * one canonical grade value. Any unknown or missing value returns `null`.
 */
export function normalizeGrade(raw: string | null | undefined): CanonicalGrade | null {
  if (raw === 'FIRST_SECONDARY' || raw === 'SECONDARY_1') return 'FIRST_SECONDARY';
  if (raw === 'SECOND_SECONDARY' || raw === 'SECONDARY_2') return 'SECOND_SECONDARY';
  return null;
}

/**
 * Convert either enum convention into `StudentProfile.schoolYear` format
 * (`SECONDARY_1` | `SECONDARY_2`), or `null` if unknown/missing.
 */
export function toStudentSchoolYear(raw: string | null | undefined): StudentSchoolYear | null {
  const normalized = normalizeGrade(raw);
  if (normalized === 'FIRST_SECONDARY') return 'SECONDARY_1';
  if (normalized === 'SECOND_SECONDARY') return 'SECONDARY_2';
  return null;
}

/**
 * Determine whether a student's registered school year differs from a course
 * or package grade.
 *
 * Policy (H2): Intentionally fail-open when either side is `null` or unknown
 * (e.g., non-academic courses with `grade = null`, or legacy/OAuth student
 * profiles without `schoolYear`) so unclassified content and legacy accounts
 * are never falsely blocked as cross-grade.
 */
export function checkGradeMismatch(
  studentSchoolYear: string | null | undefined,
  targetGrade: string | null | undefined,
): GradeMismatchResult {
  const studentGrade = normalizeGrade(studentSchoolYear);
  const normalizedTarget = normalizeGrade(targetGrade);
  if (!studentGrade || !normalizedTarget || studentGrade === normalizedTarget) {
    return { mismatch: false };
  }
  return { mismatch: true, studentGrade, targetGrade: normalizedTarget };
}

/** Safely load a student's registered schoolYear (guards minimal unit-test mocks). */
export async function loadStudentSchoolYear(
  db: Partial<Pick<PrismaClient, 'studentProfile'>>,
  studentId: string,
): Promise<string | null> {
  if (typeof db.studentProfile?.findUnique !== 'function') return null;
  const profile = await db.studentProfile.findUnique({
    where: { userId: studentId },
    select: { schoolYear: true },
  });
  return profile?.schoolYear ?? null;
}
