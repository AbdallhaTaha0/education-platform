import type { PrismaClient } from '@prisma/client';
import type { TxClient } from './types.js';

export interface SlotTuple {
  grade: string;
  subjectId: string;
  teacherId: string;
  academicYear: string;
  term: number;
  teachingMonth: string;
}

export interface PackageScope {
  grade: string | null;
  subjectId: string | null;
  teacherId: string | null;
  academicYear: string | null;
  term: number | null;
}

export interface SlotIdentity {
  position: number;
  teachingMonth: string;
  scopeException?: boolean;
  legacyGrade?: string | null;
  legacySubjectId?: string | null;
  legacyTeacherId?: string | null;
  legacyAcademicYear?: string | null;
  legacyTerm?: number | null;
}

export interface CourseEligibilityCandidate {
  id: string;
  courseKind: string | null;
  status: string;
  historical: boolean;
  revisionOwnerId: string | null;
  archivedAt: Date | null;
  deletionRequestedAt: Date | null;
  grade: string | null;
  subjectId: string | null;
  teacherId: string | null;
  academicYear: string | null;
  term: number | null;
  teachingMonth: string | null;
  firstPublicationAt?: Date | null;
  publishedAt?: Date | null;
  createdAt?: Date;
}

export type OverrideInvalidReason =
  | 'NOT_FOUND'
  | 'NOT_PUBLISHED'
  | 'NOT_MONTHLY'
  | 'HISTORICAL_OR_WORKING_COPY'
  | 'DELETION_REQUESTED'
  | 'TUPLE_MISMATCH'
  | 'DUPLICATE_IN_PACKAGE';

export function hasCompleteScope(scope: PackageScope): scope is {
  grade: string;
  subjectId: string;
  teacherId: string;
  academicYear: string;
  term: number;
} {
  return (
    typeof scope.grade === 'string' &&
    scope.grade.length > 0 &&
    typeof scope.subjectId === 'string' &&
    scope.subjectId.length > 0 &&
    typeof scope.teacherId === 'string' &&
    scope.teacherId.length > 0 &&
    typeof scope.academicYear === 'string' &&
    scope.academicYear.length > 0 &&
    typeof scope.term === 'number' &&
    Number.isInteger(scope.term)
  );
}

/** Build the derived slot tuple T(slot) from package scope and slot month. */
export function slotTupleOf(scope: PackageScope, teachingMonth: string | null | undefined): SlotTuple | null {
  if (!hasCompleteScope(scope) || typeof teachingMonth !== 'string' || !teachingMonth) {
    return null;
  }
  return {
    grade: scope.grade,
    subjectId: scope.subjectId,
    teacherId: scope.teacherId,
    academicYear: scope.academicYear,
    term: scope.term,
    teachingMonth,
  };
}

/** Build the effective tuple for VALID(slot), honoring legacy scopeException slots. */
export function effectiveSlotTuple(pkg: PackageScope, slot: SlotIdentity): SlotTuple | null {
  if (slot.scopeException) {
    return slotTupleOf(
      {
        grade: slot.legacyGrade ?? null,
        subjectId: slot.legacySubjectId ?? null,
        teacherId: slot.legacyTeacherId ?? null,
        academicYear: slot.legacyAcademicYear ?? null,
        term: slot.legacyTerm ?? null,
      },
      slot.teachingMonth,
    );
  }
  return slotTupleOf(pkg, slot.teachingMonth);
}

/** Check whether a course matches a full 6-field non-null tuple. */
export function tupleMatchesCourse(
  course: Pick<
    CourseEligibilityCandidate,
    'grade' | 'subjectId' | 'teacherId' | 'academicYear' | 'term' | 'teachingMonth'
  >,
  tuple: SlotTuple,
): boolean {
  return (
    course.grade === tuple.grade &&
    course.subjectId === tuple.subjectId &&
    course.teacherId === tuple.teacherId &&
    course.academicYear === tuple.academicYear &&
    course.term === tuple.term &&
    course.teachingMonth === tuple.teachingMonth
  );
}

/** Build the tuple of a course itself, or null if any of the 6 fields is missing. */
export function tupleOfCourse(
  course: Pick<
    CourseEligibilityCandidate,
    'grade' | 'subjectId' | 'teacherId' | 'academicYear' | 'term' | 'teachingMonth'
  >,
): SlotTuple | null {
  if (
    !course.grade ||
    !course.subjectId ||
    !course.teacherId ||
    !course.academicYear ||
    course.term === null ||
    course.term === undefined ||
    !course.teachingMonth
  ) {
    return null;
  }
  return {
    grade: course.grade,
    subjectId: course.subjectId,
    teacherId: course.teacherId,
    academicYear: course.academicYear,
    term: course.term,
    teachingMonth: course.teachingMonth,
  };
}

/**
 * Shared 7-condition ELIGIBLE(course, tuple) predicate used across slot binding,
 * manual overrides, public serialization, purchase snapshots, and presale fulfillment.
 */
export function isCourseEligibleForTuple(
  course: CourseEligibilityCandidate | null | undefined,
  tuple: SlotTuple | null | undefined,
): course is CourseEligibilityCandidate {
  if (!course || !tuple) return false;
  return (
    course.courseKind === 'MONTHLY_EXPLANATION' &&
    course.status === 'PUBLISHED' &&
    course.historical === false &&
    course.revisionOwnerId === null &&
    course.archivedAt === null &&
    course.deletionRequestedAt === null &&
    tupleMatchesCourse(course, tuple)
  );
}

/** Exact invalidation reason for admin manual override validation. */
export function overrideInvalidReason(
  course: CourseEligibilityCandidate | null | undefined,
  tuple: SlotTuple | null,
): OverrideInvalidReason | null {
  if (!course) return 'NOT_FOUND';
  if (course.historical || course.revisionOwnerId !== null) return 'HISTORICAL_OR_WORKING_COPY';
  if (course.deletionRequestedAt !== null) return 'DELETION_REQUESTED';
  if (course.status !== 'PUBLISHED' || course.archivedAt !== null) return 'NOT_PUBLISHED';
  if (course.courseKind !== 'MONTHLY_EXPLANATION') return 'NOT_MONTHLY';
  if (!tuple || !tupleMatchesCourse(course, tuple)) return 'TUPLE_MISMATCH';
  return null;
}

/** Shared VALID(slot) predicate checking both eligibility and exact tuple match. */
export function isSlotBindingValid(
  pkg: PackageScope,
  slot: SlotIdentity & { courseId: string | null },
  course: CourseEligibilityCandidate | null | undefined,
): boolean {
  if (!slot.courseId || !course || course.id !== slot.courseId) return false;
  return isCourseEligibleForTuple(course, effectiveSlotTuple(pkg, slot));
}

function compareTimestampAsc(a: Date | null | undefined, b: Date | null | undefined): number {
  const ta = a ? a.getTime() : Number.POSITIVE_INFINITY;
  const tb = b ? b.getTime() : Number.POSITIVE_INFINITY;
  if (ta !== tb) return ta - tb;
  return 0;
}

/** Deterministic tie-break order matching ADR-0002 / migration SQL:
 * COALESCE(firstPublicationAt, publishedAt, createdAt) ASC,
 * publishedAt ASC NULLS LAST, createdAt ASC, id ASC. */
export function sortEligibleCourses<
  T extends Pick<CourseEligibilityCandidate, 'id' | 'firstPublicationAt' | 'publishedAt' | 'createdAt'>,
>(courses: readonly T[]): T[] {
  return [...courses].sort((a, b) => {
    const firstA = a.firstPublicationAt ?? a.publishedAt ?? a.createdAt ?? null;
    const firstB = b.firstPublicationAt ?? b.publishedAt ?? b.createdAt ?? null;
    const byFirst = compareTimestampAsc(firstA, firstB);
    if (byFirst !== 0) return byFirst;

    const byPub = compareTimestampAsc(a.publishedAt ?? null, b.publishedAt ?? null);
    if (byPub !== 0) return byPub;

    const byCreated = compareTimestampAsc(a.createdAt ?? null, b.createdAt ?? null);
    if (byCreated !== 0) return byCreated;

    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export const COURSE_ELIGIBLE_SELECT = {
  id: true,
  slug: true,
  titleAr: true,
  titleEn: true,
  coverId: true,
  courseKind: true,
  status: true,
  historical: true,
  revisionOwnerId: true,
  archivedAt: true,
  deletionRequestedAt: true,
  grade: true,
  subjectId: true,
  teacherId: true,
  academicYear: true,
  term: true,
  teachingMonth: true,
  firstPublicationAt: true,
  publishedAt: true,
  createdAt: true,
} as const;

export interface ResolvedEligibleCourse extends CourseEligibilityCandidate {
  slug: string;
  titleAr: string;
  titleEn: string;
  coverId: string | null;
}

/** Deterministic RESOLVE(tuple) backed by D1/SQLite. Returns winner or null. */
export async function resolveCourseForTuple(
  db: PrismaClient | TxClient,
  tuple: SlotTuple,
  excludeCourseId?: string,
): Promise<ResolvedEligibleCourse | null> {
  const candidates = await db.course.findMany({
    where: {
      courseKind: 'MONTHLY_EXPLANATION',
      status: 'PUBLISHED',
      historical: false,
      revisionOwnerId: null,
      archivedAt: null,
      deletionRequestedAt: null,
      grade: tuple.grade,
      subjectId: tuple.subjectId,
      teacherId: tuple.teacherId,
      academicYear: tuple.academicYear,
      term: tuple.term,
      teachingMonth: tuple.teachingMonth,
      ...(excludeCourseId ? { id: { not: excludeCourseId } } : {}),
    },
    select: COURSE_ELIGIBLE_SELECT,
  });
  const eligible = candidates.filter((c) => isCourseEligibleForTuple(c, tuple));
  if (eligible.length === 0) return null;
  return sortEligibleCourses(eligible)[0] ?? null;
}

/** Check whether two package scopes differ on any of the 5 scope columns. */
export function scopeChanged(a: PackageScope, b: PackageScope): boolean {
  return (
    a.grade !== b.grade ||
    a.subjectId !== b.subjectId ||
    a.teacherId !== b.teacherId ||
    a.academicYear !== b.academicYear ||
    a.term !== b.term
  );
}
