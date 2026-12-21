import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../infra/d1-chunk.js';
import { withEntityLocks } from '../../infra/locks-do.js';
import { pageInfo, type ListPage } from '../../list-pagination.js';
import { ApiError } from '../identity/errors.js';
import { cairoDeadline, invalid } from './academic.js';
import { auditBestEffort } from './audit.js';
import { cleanupUnusedCover, validateCourseCover } from './courses/cover.js';
import {
  COURSE_ELIGIBLE_SELECT,
  overrideInvalidReason,
  scopeChanged,
  slotTupleOf,
  type PackageScope,
} from './packages-eligibility.js';
import { reconcileSlotLocked } from './packages-hooks.js';
import {
  publicPackageView,
  purgePackageEdgeCaches,
  type PublicPackageView,
} from './packages-public.js';
import { assertUuid, nonBlankString, rejectUnknownFields, validatePrice } from './validation.js';

export { publicPackageView, publicSlotView } from './packages-public.js';
export type { PublicPackageView, PublicSlotView } from './packages-public.js';
export const publicPackage = publicPackageView;

const PACKAGE_FIELDS = new Set([
  'titleAr',
  'titleEn',
  'descriptionAr',
  'descriptionEn',
  'coverImage',
  'pricePiastres',
  'endsAt',
  'status',
  'expectedVersion',
  'grade',
  'subjectId',
  'teacherId',
  'academicYear',
  'term',
  'slots',
]);

const SLOT_FIELDS = new Set(['teachingMonth', 'overrideCourseId']);
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR_PATTERN = /^\d{4}\/\d{4}$/;

export const memberInclude = {
  subject: { select: { id: true, slug: true, nameAr: true, nameEn: true, active: true } },
  teacher: {
    select: {
      id: true,
      slug: true,
      nameAr: true,
      nameEn: true,
      bioAr: true,
      bioEn: true,
      active: true,
    },
  },
  members: {
    orderBy: { position: 'asc' as const },
    include: {
      course: {
        select: {
          ...COURSE_ELIGIBLE_SELECT,
          subject: { select: { id: true, slug: true, nameAr: true, nameEn: true, active: true } },
          teacher: {
            select: {
              id: true,
              slug: true,
              nameAr: true,
              nameEn: true,
              bioAr: true,
              bioEn: true,
              active: true,
            },
          },
          plans: { select: { currentPricePiastres: true } },
        },
      },
    },
  },
};

export interface AdminSlotView {
  position: number;
  teachingMonth: string;
  bindingMode: 'AUTO' | 'MANUAL';
  state: 'BOUND' | 'COMING_SOON';
  scopeException: boolean;
  boundAt: string | null;
  course: {
    id: string;
    titleAr: string;
    titleEn: string;
    status: string;
  } | null;
}

export interface AdminPackageView {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  coverUrl: string | null;
  pricePiastres: number;
  endsAt: string;
  status: string;
  version: number;
  grade: string | null;
  subjectId: string | null;
  teacherId: string | null;
  academicYear: string | null;
  term: number | null;
  mixedScope: boolean;
  subject: { id: string; slug: string; nameAr: string; nameEn: string; active: boolean } | null;
  teacher: {
    id: string;
    slug: string;
    nameAr: string;
    nameEn: string;
    bioAr: string | null;
    bioEn: string | null;
    active: boolean;
  } | null;
  slots: AdminSlotView[];
  existingPurchaseCount: number;
  createdAt: string;
  updatedAt: string;
}

export async function loadPackageWithMembers(prisma: PrismaClient, id: string) {
  const row = await prisma.coursePackage.findUnique({ where: { id }, include: memberInclude });
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Package not found.');
  return row;
}

export type LoadedPackage = Awaited<ReturnType<typeof loadPackageWithMembers>>;

export function adminPackageView(row: LoadedPackage, existingPurchaseCount: number): AdminPackageView {
  return {
    id: row.id,
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    coverUrl: row.coverId ? `/admin/catalog/packages/${row.id}/cover?v=${row.coverId}` : null,
    pricePiastres: row.pricePiastres,
    endsAt: row.endsAt.toISOString(),
    status: row.status,
    version: row.version,
    grade: row.grade,
    subjectId: row.subjectId,
    teacherId: row.teacherId,
    academicYear: row.academicYear,
    term: row.term,
    mixedScope: row.mixedScope,
    subject: row.subject ?? null,
    teacher: row.teacher ?? null,
    slots: [...row.members]
      .sort((a, b) => a.position - b.position)
      .map((m) => ({
        position: m.position,
        teachingMonth: m.teachingMonth,
        bindingMode: m.bindingMode === 'MANUAL' ? 'MANUAL' : 'AUTO',
        state: m.courseId && m.course ? 'BOUND' : 'COMING_SOON',
        scopeException: m.scopeException,
        boundAt: m.boundAt ? m.boundAt.toISOString() : null,
        course:
          m.courseId && m.course
            ? {
                id: m.course.id,
                titleAr: m.course.titleAr,
                titleEn: m.course.titleEn,
                status: m.course.status,
              }
            : null,
      })),
    existingPurchaseCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface ParsedSlotInput {
  inputIndex: number;
  teachingMonth: string;
  overrideSpecified: boolean;
  overrideCourseId: string | null;
}

function parseSlotsInput(raw: unknown): ParsedSlotInput[] {
  if (!Array.isArray(raw) || raw.length !== 3) invalid('slots');
  const parsed: ParsedSlotInput[] = [];
  const seenMonths = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    rejectUnknownFields(entry, SLOT_FIELDS);
    const b = entry as Record<string, unknown>;
    const teachingMonth = b.teachingMonth;
    if (typeof teachingMonth !== 'string' || !MONTH_PATTERN.test(teachingMonth)) {
      invalid(`slots[${i}].teachingMonth`);
    }
    if (seenMonths.has(teachingMonth)) {
      invalid('slots');
    }
    seenMonths.add(teachingMonth);
    const overrideSpecified = 'overrideCourseId' in b && b.overrideCourseId !== undefined;
    let overrideCourseId: string | null = null;
    if (overrideSpecified && b.overrideCourseId !== null) {
      overrideCourseId = assertUuid(b.overrideCourseId, `slots[${i}].overrideCourseId`);
    }
    parsed.push({ inputIndex: i, teachingMonth, overrideSpecified, overrideCourseId });
  }
  return parsed.sort((a, b) => (a.teachingMonth < b.teachingMonth ? -1 : a.teachingMonth > b.teachingMonth ? 1 : 0));
}

function validateGrade(value: unknown): string {
  if (typeof value !== 'string' || !['FIRST_SECONDARY', 'SECOND_SECONDARY'].includes(value)) {
    invalid('grade');
  }
  return value;
}

function validateAcademicYear(value: unknown): string {
  if (typeof value !== 'string' || !YEAR_PATTERN.test(value)) invalid('academicYear');
  const [first, second] = value.split('/').map(Number);
  if (first! < 2000 || second! !== first! + 1 || second! > 2200) invalid('academicYear');
  return value;
}

function validateTerm(value: unknown): number {
  if (value !== 1 && value !== 2) invalid('term');
  return value;
}

function scopeSummary(scope: PackageScope): Record<string, unknown> {
  return {
    grade: scope.grade,
    subjectId: scope.subjectId,
    teacherId: scope.teacherId,
    academicYear: scope.academicYear,
    term: scope.term,
  };
}

/**
 * Create or update a 3-month auto-linked package.
 * C-1 safe write order on update:
 *   1. Pre-clear invalidated PackageMember bindings
 *   2. CAS update CoursePackage (version = version + 1)
 *   3. Write target 3 slots keyed by teachingMonth identity (positions 1..3 sorted ASC)
 *   4. Synchronously reconcile unbound AUTO slots
 *   5. Audit via auditBestEffort & purge edge caches
 */
export async function savePackage(
  prisma: PrismaClient,
  actorId: string,
  id: string | null,
  raw: unknown,
  storage?: { deleteObject(key: string): Promise<void> } | null,
): Promise<AdminPackageView> {
  rejectUnknownFields(raw, PACKAGE_FIELDS);
  const body = raw as Record<string, unknown>;
  if (id) assertUuid(id);

  const lockKey = id ? `package:${id}` : `packages:create:${randomUUID()}`;

  return withEntityLocks([lockKey], async (signal) => {
    const now = new Date();
    const prior = id ? await loadPackageWithMembers(prisma, id) : null;

    if (prior) {
      if (prior.status === 'ARCHIVED') {
        throw new ApiError(409, 'PACKAGE_UNAVAILABLE', 'Archived packages cannot be edited.');
      }
      if (body.expectedVersion !== prior.version) {
        throw new ApiError(409, 'OFFER_CHANGED', 'Review the latest package version.');
      }
    } else if (body.expectedVersion !== undefined) {
      invalid('expectedVersion');
    }

    const value = (key: string) =>
      body[key] === undefined ? (prior as unknown as Record<string, unknown> | null)?.[key] : body[key];

    const status = String(value('status') ?? 'DRAFT');
    if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) invalid('status');
    if (prior?.status === 'PUBLISHED' && status === 'DRAFT') {
      invalid('status');
    }

    const archiveOnly = prior !== null && status === 'ARCHIVED';
    if (archiveOnly) {
      const updated = await prisma.coursePackage.updateMany({
        where: { id: prior.id, version: prior.version },
        data: { status: 'ARCHIVED', version: { increment: 1 }, updatedAt: now },
      });
      if (updated.count === 0) {
        throw new ApiError(409, 'OFFER_CHANGED', 'Review the latest package version.');
      }
      const [fresh, purchaseCount] = await Promise.all([
        loadPackageWithMembers(prisma, prior.id),
        prisma.packagePurchase.count({ where: { packageId: prior.id, completedAt: { not: null } } }),
      ]);
      await auditBestEffort(prisma, {
        actorUserId: actorId,
        action: 'PACKAGE_ARCHIVED',
        entityType: 'CoursePackage',
        entityId: prior.id,
        metadata: {
          changedFields: ['status'],
          version: fresh.version,
          existingPurchaseCount: purchaseCount,
          status: 'ARCHIVED',
        },
      });
      await purgePackageEdgeCaches([prior.id]);
      return adminPackageView(fresh, purchaseCount);
    }

    const grade = validateGrade(value('grade'));
    const subjectId = assertUuid(value('subjectId'), 'subjectId');
    const teacherId = assertUuid(value('teacherId'), 'teacherId');
    const academicYear = validateAcademicYear(value('academicYear'));
    const term = validateTerm(value('term'));

    const [subject, teacher] = await Promise.all([
      prisma.subject.findUnique({ where: { id: subjectId }, select: { id: true, active: true } }),
      prisma.teacher.findUnique({ where: { id: teacherId }, select: { id: true, active: true } }),
    ]);
    if (!subject || !subject.active) invalid('subjectId');
    if (!teacher || !teacher.active) invalid('teacherId');

    const endsAt = body.endsAt === undefined && prior ? prior.endsAt : cairoDeadline(body.endsAt);
    if (status === 'PUBLISHED' && endsAt <= now) {
      throw new ApiError(409, 'OFFER_EXPIRED', 'The package deadline has passed.');
    }

    const data = {
      titleAr: nonBlankString(value('titleAr'), 'titleAr', 300),
      titleEn: nonBlankString(value('titleEn'), 'titleEn', 300),
      descriptionAr: nonBlankString(value('descriptionAr'), 'descriptionAr', 5000),
      descriptionEn: nonBlankString(value('descriptionEn'), 'descriptionEn', 5000),
      pricePiastres: validatePrice(value('pricePiastres'), 'pricePiastres'),
      endsAt,
      status,
      grade,
      subjectId,
      teacherId,
      academicYear,
      term,
    };

    // Hoist cover validation BEFORE any PackageMember pre-clear writes on non-transactional D1.
    const hasCoverUpdate = 'coverImage' in body && body.coverImage !== undefined;
    const validatedCover =
      hasCoverUpdate && body.coverImage !== null ? validateCourseCover(body.coverImage) : null;

    const nextScope: PackageScope = { grade, subjectId, teacherId, academicYear, term };
    const priorScope: PackageScope | null = prior
      ? {
          grade: prior.grade,
          subjectId: prior.subjectId,
          teacherId: prior.teacherId,
          academicYear: prior.academicYear,
          term: prior.term,
        }
      : null;
    const isScopeEdit = priorScope !== null && scopeChanged(priorScope, nextScope);

    const slotInputs: ParsedSlotInput[] =
      body.slots === undefined && prior
        ? [...prior.members]
            .sort((a, b) => a.teachingMonth.localeCompare(b.teachingMonth))
            .map((m, idx) => ({
              inputIndex: idx,
              teachingMonth: m.teachingMonth,
              overrideSpecified: false,
              overrideCourseId: null,
            }))
        : parseSlotsInput(body.slots);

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
    const carriedByMonth = new Map<string, typeof prior extends null ? never : LoadedPackage['members'][number]>();
    if (prior && !isScopeEdit) {
      for (const s of slotInputs) {
        const prev = priorByMonth.get(s.teachingMonth);
        if (!prev) continue;
        if (s.overrideSpecified) continue;
        if (prev.courseId && requestedOverrideIds.has(prev.courseId)) continue;
        carriedByMonth.set(s.teachingMonth, prev);
      }
    }

    const targetRows = slotInputs.map((s, idx) => {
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

    const newMixedScope = isScopeEdit
      ? false
      : targetRows.some((r) => r.scopeException);

    const overrideEvents: Array<{
      action: 'PACKAGE_SLOT_OVERRIDE_SET' | 'PACKAGE_SLOT_OVERRIDE_CLEARED';
      position: number;
      teachingMonth: string;
      previousCourseId?: string;
      newCourseId?: string;
    }> = [];
    const scopeUnboundEvents: Array<{
      position: number;
      teachingMonth: string;
      previousCourseId: string;
    }> = [];

    if (prior) {
      // Track invalidated slots for step 2 pre-clear & audit.
      const invalidatedPositions: number[] = [];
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

      // Step 2 (C-1 safe): check lease health (SEC-MIN-05) and pre-clear invalidated bindings + legacy* columns BEFORE updating CoursePackage scope.
      if (signal.aborted) {
        throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Package lock expired; please retry.');
      }
      if (invalidatedPositions.length > 0) {
        await prisma.packageMember.updateMany({
          where: { packageId: prior.id, position: { in: invalidatedPositions } },
          data: {
            courseId: null,
            bindingMode: 'AUTO',
            scopeException: false,
            legacyGrade: null,
            legacySubjectId: null,
            legacyTeacherId: null,
            legacyAcademicYear: null,
            legacyTerm: null,
            boundAt: null,
          },
        });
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

    // Optional cover image: `undefined` leaves untouched, `null` clears, object uploads a new CourseCover.
    let coverIdPatch: { coverId?: string | null } = {};
    let createdCoverId: string | null = null;
    if (hasCoverUpdate) {
      if (body.coverImage === null) {
        coverIdPatch = { coverId: null };
      } else if (validatedCover) {
        const createdCover = await prisma.courseCover.create({
          data: validatedCover,
          select: { id: true },
        });
        createdCoverId = createdCover.id;
        coverIdPatch = { coverId: createdCover.id };
      }
    }

    // Step 3: CAS package write.
    let savedId: string;
    let savedVersion: number;
    try {
      if (prior) {
        const updated = await prisma.coursePackage.updateMany({
          where: { id: prior.id, version: prior.version },
          data: {
            ...data,
            ...coverIdPatch,
            mixedScope: newMixedScope,
            version: { increment: 1 },
            updatedAt: now,
          },
        });
        if (updated.count === 0) {
          throw new ApiError(409, 'OFFER_CHANGED', 'Review the latest package version.');
        }
        savedId = prior.id;
        savedVersion = prior.version + 1;
      } else {
        const created = await prisma.coursePackage.create({
          data: { ...data, ...coverIdPatch, mixedScope: false },
          select: { id: true, version: true },
        });
        savedId = created.id;
        savedVersion = created.version;
      }
    } catch (err) {
      if (createdCoverId) {
        await prisma.courseCover.delete({ where: { id: createdCoverId } }).catch(() => undefined);
      }
      throw err;
    }

    // Hard-delete replaced/removed prior cover row (and R2 object if storageKey set) when unreferenced.
    if (hasCoverUpdate && prior?.coverId && prior.coverId !== createdCoverId) {
      await cleanupUnusedCover(prisma, prior.coverId, storage);
    }

    // Step 4 (CR-05): Never deleteMany + createMany on D1 (no SQL rollback).
    // On create, insert the 3 canonical slots directly.
    // On update, stage changing teachingMonth values with temporary unique placeholders
    // and upsert each canonical row in place by (packageId, position) so a package never drops to 0 slots.
    if (!prior) {
      await prisma.packageMember.createMany({
        data: targetRows.map((r) => ({ packageId: savedId, ...r })),
      });
    } else {
      const priorByPos = new Map(prior.members.map((m) => [m.position, m]));
      const tempSuffix = randomUUID().slice(0, 8);
      for (const r of targetRows) {
        const prev = priorByPos.get(r.position);
        if (prev && (prev.teachingMonth !== r.teachingMonth || prev.courseId !== r.courseId)) {
          await prisma.packageMember.update({
            where: { packageId_position: { packageId: savedId, position: r.position } },
            data: {
              ...(prev.teachingMonth !== r.teachingMonth
                ? { teachingMonth: `__tmp_${r.position}_${tempSuffix}` }
                : {}),
              ...(prev.courseId !== r.courseId ? { courseId: null } : {}),
            },
          });
        }
      }
      for (const r of targetRows) {
        await prisma.packageMember.upsert({
          where: { packageId_position: { packageId: savedId, position: r.position } },
          create: { packageId: savedId, ...r },
          update: {
            teachingMonth: r.teachingMonth,
            courseId: r.courseId,
            bindingMode: r.bindingMode,
            scopeException: r.scopeException,
            legacyGrade: r.legacyGrade,
            legacySubjectId: r.legacySubjectId,
            legacyTeacherId: r.legacyTeacherId,
            legacyAcademicYear: r.legacyAcademicYear,
            legacyTerm: r.legacyTerm,
            boundAt: r.boundAt,
          },
        });
      }
    }

    // Step 5: Synchronously reconcile all unbound AUTO slots so response reflects auto-bindings immediately.
    for (const r of targetRows) {
      if (r.bindingMode === 'AUTO' && r.courseId === null) {
        await reconcileSlotLocked(prisma, savedId, r.position, {
          trigger: 'save',
          actorUserId: actorId,
          now,
        });
      }
    }

    const [fresh, purchaseCount] = await Promise.all([
      loadPackageWithMembers(prisma, savedId),
      prisma.packagePurchase.count({ where: { packageId: savedId, completedAt: { not: null } } }),
    ]);

    // Step 6: Best-effort structured audit logs (zero PII, zero silent drops).
    const changedFields = Object.keys(body).filter((k) => k !== 'expectedVersion');
    await auditBestEffort(prisma, {
      actorUserId: actorId,
      action: prior ? 'PACKAGE_UPDATED' : 'PACKAGE_CREATED',
      entityType: 'CoursePackage',
      entityId: savedId,
      metadata: {
        changedFields,
        version: savedVersion,
        existingPurchaseCount: purchaseCount,
        ...(priorScope ? { beforeScope: scopeSummary(priorScope) } : {}),
        afterScope: scopeSummary(nextScope),
        status: data.status,
      },
    });
    for (const ev of scopeUnboundEvents) {
      await auditBestEffort(prisma, {
        actorUserId: actorId,
        action: 'PACKAGE_SLOT_UNBOUND',
        entityType: 'PackageMember',
        entityId: `${savedId}:${ev.position}`,
        metadata: {
          trigger: 'save',
          teachingMonth: ev.teachingMonth,
          previousCourseId: ev.previousCourseId,
          reason: 'SCOPE_EDIT',
        },
      });
    }
    for (const ev of overrideEvents) {
      await auditBestEffort(prisma, {
        actorUserId: actorId,
        action: ev.action,
        entityType: 'PackageMember',
        entityId: `${savedId}:${ev.position}`,
        metadata: {
          teachingMonth: ev.teachingMonth,
          ...(ev.previousCourseId ? { previousCourseId: ev.previousCourseId } : {}),
          ...(ev.newCourseId ? { newCourseId: ev.newCourseId } : {}),
        },
      });
    }

    await purgePackageEdgeCaches([savedId]);
    return adminPackageView(fresh, purchaseCount);
  });
}

async function fetchPurchaseCounts(
  prisma: PrismaClient,
  packageIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (packageIds.length === 0) return counts;
  if (typeof prisma.packagePurchase?.groupBy === 'function') {
    for (const idChunk of chunkForIn(packageIds, 2)) {
      const grouped = await prisma.packagePurchase.groupBy({
        by: ['packageId'],
        where: { packageId: { in: idChunk }, completedAt: { not: null } },
        _count: { _all: true },
      });
      for (const g of grouped) counts.set(g.packageId, g._count._all);
    }
    return counts;
  }
  return counts;
}

export async function listPackages(
  prisma: PrismaClient,
  admin = false,
  paging?: Pick<ListPage, 'page' | 'pageSize'>,
): Promise<AdminPackageView[] | PublicPackageView[]> {
  const now = new Date();
  const where = admin
    ? {}
    : {
        status: 'PUBLISHED',
        endsAt: { gt: now },
        subject: { active: true },
        teacher: { active: true },
      };
  const rows = await prisma.coursePackage.findMany({
    where,
    include: memberInclude,
    orderBy: { createdAt: 'desc' },
    take: paging ? paging.pageSize : 100,
    ...(paging ? { skip: (paging.page - 1) * paging.pageSize } : {}),
  });
  if (!admin) {
    return rows.map((r) => publicPackageView(r, now));
  }
  const counts = await fetchPurchaseCounts(
    prisma,
    rows.map((r) => r.id),
  );
  return rows.map((r) => adminPackageView(r, counts.get(r.id) ?? 0));
}

export async function listPackagesPage(
  prisma: PrismaClient,
  admin: boolean,
  paging: ListPage,
) {
  const now = new Date();
  const where = admin
    ? {}
    : {
        status: 'PUBLISHED',
        endsAt: { gt: now },
        subject: { active: true },
        teacher: { active: true },
      };
  const total = await prisma.coursePackage.count({ where });
  const pagination = pageInfo(paging, total);
  const packages = await listPackages(prisma, admin, {
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
  return { packages, pagination };
}

export async function deletePackage(
  prisma: PrismaClient,
  actorId: string,
  id: string,
  storage?: { deleteObject(key: string): Promise<void> } | null,
): Promise<{ deleted: true; id: string }> {
  assertUuid(id);
  return withEntityLocks([`package:${id}`], async (signal) => {
    if (signal.aborted) {
      throw new ApiError(503, 'LOCK_UNAVAILABLE', 'Package lock expired; please retry.');
    }
    const existing = await prisma.coursePackage.findUnique({
      where: { id },
      select: { id: true, status: true, version: true, coverId: true },
    });
    if (!existing) {
      throw new ApiError(404, 'NOT_FOUND', 'Package not found.');
    }
    const purchaseCount = await prisma.packagePurchase.count({
      where: { packageId: id },
    });
    if (purchaseCount > 0) {
      throw new ApiError(
        409,
        'PACKAGE_HAS_PURCHASES',
        'Cannot delete a package that has purchases. Archive it instead.',
      );
    }
    await prisma.coursePackage.delete({ where: { id } });
    if (existing.coverId) {
      await cleanupUnusedCover(prisma, existing.coverId, storage);
    }
    await auditBestEffort(prisma, {
      actorUserId: actorId,
      action: 'PACKAGE_DELETED',
      entityType: 'CoursePackage',
      entityId: id,
      metadata: { status: existing.status, version: existing.version },
    });
    await purgePackageEdgeCaches([id]);
    return { deleted: true, id };
  });
}
