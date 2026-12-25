import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../../infra/locks-do.js';
import { ApiError } from '../../identity/errors.js';
import { cairoDeadline, invalid } from '../academic.js';
import { auditBestEffort } from '../audit.js';
import { cleanupUnusedCover, validateCourseCover } from '../courses/cover.js';
import { scopeChanged, type PackageScope } from '../packages-eligibility.js';
import { reconcileSlotLocked } from '../packages-hooks.js';
import { purgePackageEdgeCaches } from '../packages-public.js';
import { assertUuid, nonBlankString, rejectUnknownFields, validatePrice } from '../validation.js';
import { archivePackageLocked, auditPackageSave } from './save-helpers.js';
import { validateAndPlanSlots } from './save-slots.js';
import {
  adminPackageView,
  loadPackageWithMembers,
  type AdminPackageView,
} from './serializer.js';
import {
  PACKAGE_FIELDS,
  validateAcademicYear,
  validateGrade,
  validateTerm,
} from './validation.js';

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
      return archivePackageLocked(prisma, actorId, prior, now);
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

    const { targetRows, newMixedScope, invalidatedPositions, overrideEvents, scopeUnboundEvents } =
      await validateAndPlanSlots(prisma, prior, body.slots, nextScope, isScopeEdit, now);

    // Step 2 (C-1 safe): check lease health (SEC-MIN-05) and pre-clear invalidated bindings + legacy* columns BEFORE updating CoursePackage scope.
    if (prior) {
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
    await auditPackageSave(prisma, {
      actorId,
      savedId,
      savedVersion,
      isUpdate: prior !== null,
      changedFields,
      existingPurchaseCount: purchaseCount,
      priorScope,
      nextScope,
      status: data.status,
      scopeUnboundEvents,
      overrideEvents,
    });

    await purgePackageEdgeCaches([savedId]);
    return adminPackageView(fresh, purchaseCount);
  });
}
