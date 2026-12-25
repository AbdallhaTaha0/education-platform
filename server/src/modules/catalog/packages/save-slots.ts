import type { PrismaClient } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import { invalid } from '../academic.js';
import {
  COURSE_ELIGIBLE_SELECT,
  overrideInvalidReason,
  slotTupleOf,
  type PackageScope,
} from '../packages-eligibility.js';
import type { LoadedPackage } from './serializer.js';
import { parseSlotsInput, type ParsedSlotInput } from './validation.js';

export interface TargetSlotRow {
  position: number;
  teachingMonth: string;
  courseId: string | null;
  bindingMode: 'AUTO' | 'MANUAL';
  scopeException: boolean;
  legacyGrade: string | null;
  legacySubjectId: string | null;
  legacyTeacherId: string | null;
  legacyAcademicYear: string | null;
  legacyTerm: number | null;
  boundAt: Date | null;
}

export interface SlotOverrideEvent {
  action: 'PACKAGE_SLOT_OVERRIDE_SET' | 'PACKAGE_SLOT_OVERRIDE_CLEARED';
  position: number;
  teachingMonth: string;
  previousCourseId?: string;
  newCourseId?: string;
}

export interface ScopeUnboundEvent {
  position: number;
  teachingMonth: string;
  previousCourseId: string;
}

export interface SlotSavePlan {
  targetRows: TargetSlotRow[];
  newMixedScope: boolean;
  invalidatedPositions: number[];
  overrideEvents: SlotOverrideEvent[];
  scopeUnboundEvents: ScopeUnboundEvent[];
}

export async function validateAndPlanSlots(
  prisma: PrismaClient,
  prior: LoadedPackage | null,
  rawSlots: unknown,
  nextScope: PackageScope,
  isScopeEdit: boolean,
  now: Date,
): Promise<SlotSavePlan> {
  const slotInputs: ParsedSlotInput[] =
    rawSlots === undefined && prior
      ? [...prior.members]
          .sort((a, b) => a.teachingMonth.localeCompare(b.teachingMonth))
          .map((m, idx) => ({
            inputIndex: idx,
            teachingMonth: m.teachingMonth,
            overrideSpecified: false,
            overrideCourseId: null,
          }))
      : parseSlotsInput(rawSlots);

  if (slotInputs.length !== 3) invalid('slots');

  // Validate all explicitly supplied overrideCourseId entries against the NEW scope.
  const requestedOverrideIds = new Set<string>();
  const overrideCourseIds = slotInputs
    .filter((s) => s.overrideSpecified && s.overrideCourseId !== null)
    .map((s) => s.overrideCourseId!);

  const overrideCourses =
    overrideCourseIds.length > 0
      ? await prisma.course.findMany({
          where: { id: { in: overrideCourseIds } },
          select: COURSE_ELIGIBLE_SELECT,
        })
      : [];
  const overrideCourseById = new Map(overrideCourses.map((c) => [c.id, c]));

  for (const s of slotInputs) {
    if (!s.overrideSpecified || s.overrideCourseId === null) continue;
    if (requestedOverrideIds.has(s.overrideCourseId)) {
      throw new ApiError(
        409,
        'PACKAGE_SLOT_OVERRIDE_INVALID',
        'Duplicate course override within package.',
        { field: `slots[${s.inputIndex}].overrideCourseId`, reason: 'DUPLICATE_IN_PACKAGE' },
      );
    }
    requestedOverrideIds.add(s.overrideCourseId);
    const course = overrideCourseById.get(s.overrideCourseId);
    const tuple = slotTupleOf(nextScope, s.teachingMonth);
    const reason = overrideInvalidReason(course, tuple);
    if (reason !== null) {
      throw new ApiError(
        409,
        'PACKAGE_SLOT_OVERRIDE_INVALID',
        `Course cannot be assigned to slot ${s.teachingMonth}.`,
        { field: `slots[${s.inputIndex}].overrideCourseId`, reason },
      );
    }
  }

  const priorByMonth = new Map((prior?.members ?? []).map((m) => [m.teachingMonth, m]));
  const newMonthsSet = new Set(slotInputs.map((s) => s.teachingMonth));

  // Also guard against a carried-over slot holding the same courseId as an explicit override on another slot.
  const carriedByMonth = new Map<string, LoadedPackage['members'][number]>();
  if (prior && !isScopeEdit) {
    for (const s of slotInputs) {
      const prev = priorByMonth.get(s.teachingMonth);
      if (!prev) continue;
      if (s.overrideSpecified) continue;
      if (prev.courseId && requestedOverrideIds.has(prev.courseId)) continue;
      carriedByMonth.set(s.teachingMonth, prev);
    }
  }

  const targetRows: TargetSlotRow[] = slotInputs.map((s, idx) => {
    const position = idx + 1;
    const carried = carriedByMonth.get(s.teachingMonth);
    if (s.overrideSpecified && s.overrideCourseId !== null) {
      return {
        position,
        teachingMonth: s.teachingMonth,
        courseId: s.overrideCourseId,
        bindingMode: 'MANUAL' as const,
        scopeException: false,
        legacyGrade: null,
        legacySubjectId: null,
        legacyTeacherId: null,
        legacyAcademicYear: null,
        legacyTerm: null,
        boundAt: now,
      };
    }
    if (!s.overrideSpecified && carried) {
      return {
        position,
        teachingMonth: s.teachingMonth,
        courseId: carried.courseId,
        bindingMode: (carried.bindingMode === 'MANUAL' ? 'MANUAL' : 'AUTO') as 'AUTO' | 'MANUAL',
        scopeException: carried.scopeException,
        legacyGrade: carried.legacyGrade,
        legacySubjectId: carried.legacySubjectId,
        legacyTeacherId: carried.legacyTeacherId,
        legacyAcademicYear: carried.legacyAcademicYear,
        legacyTerm: carried.legacyTerm,
        boundAt: carried.boundAt,
      };
    }
    return {
      position,
      teachingMonth: s.teachingMonth,
      courseId: null,
      bindingMode: 'AUTO' as const,
      scopeException: false,
      legacyGrade: null,
      legacySubjectId: null,
      legacyTeacherId: null,
      legacyAcademicYear: null,
      legacyTerm: null,
      boundAt: null,
    };
  });

  const newMixedScope = isScopeEdit ? false : targetRows.some((r) => r.scopeException);
  const overrideEvents: SlotOverrideEvent[] = [];
  const scopeUnboundEvents: ScopeUnboundEvent[] = [];
  const invalidatedPositions: number[] = [];

  if (prior) {
    for (const prev of prior.members) {
      const input = slotInputs.find((s) => s.teachingMonth === prev.teachingMonth);
      const kept =
        !isScopeEdit &&
        input !== undefined &&
        !input.overrideSpecified &&
        !(prev.courseId && requestedOverrideIds.has(prev.courseId));
      if (!kept) {
        if (prev.courseId) {
          invalidatedPositions.push(prev.position);
          if (isScopeEdit || !newMonthsSet.has(prev.teachingMonth)) {
            scopeUnboundEvents.push({
              position: prev.position,
              teachingMonth: prev.teachingMonth,
              previousCourseId: prev.courseId,
            });
          }
        }
        if (input?.overrideSpecified && input.overrideCourseId === null && prev.bindingMode === 'MANUAL') {
          overrideEvents.push({
            action: 'PACKAGE_SLOT_OVERRIDE_CLEARED',
            position: prev.position,
            teachingMonth: prev.teachingMonth,
            ...(prev.courseId ? { previousCourseId: prev.courseId } : {}),
          });
        }
      }
    }
  }

  // Track explicit override pins.
  for (let i = 0; i < slotInputs.length; i += 1) {
    const s = slotInputs[i]!;
    if (s.overrideSpecified && s.overrideCourseId !== null) {
      const prev = priorByMonth.get(s.teachingMonth);
      if (!prev || prev.courseId !== s.overrideCourseId || prev.bindingMode !== 'MANUAL') {
        overrideEvents.push({
          action: 'PACKAGE_SLOT_OVERRIDE_SET',
          position: i + 1,
          teachingMonth: s.teachingMonth,
          ...(prev?.courseId ? { previousCourseId: prev.courseId } : {}),
          newCourseId: s.overrideCourseId,
        });
      }
    }
  }

  return {
    targetRows,
    newMixedScope,
    invalidatedPositions,
    overrideEvents,
    scopeUnboundEvents,
  };
}
