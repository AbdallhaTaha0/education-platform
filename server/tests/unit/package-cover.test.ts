import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { cleanupUnusedCover, readPackageCover } from '../../src/modules/catalog/courses/cover.js';
import { publicPackageView, type PackageRowForPublic } from '../../src/modules/catalog/packages-public.js';
import { deletePackage, savePackage } from '../../src/modules/catalog/packages.js';

vi.mock('../../src/infra/locks-do.js', () => ({
  withEntityLocks: async (_keys: string[], fn: (signal: AbortSignal) => Promise<unknown>) =>
    fn(new AbortController().signal),
}));

const PKG_ID = '11111111-1111-4111-8111-111111111111';
const COVER_ID = '22222222-2222-4222-8222-222222222222';
const NEW_COVER_ID = '22222222-2222-4222-8222-999999999999';
const COURSE_ID = '33333333-3333-4333-8333-333333333333';
const COURSE_COVER_ID = '44444444-4444-4444-8444-444444444444';
const SUBJECT_ID = '55555555-5555-4555-8555-555555555555';
const TEACHER_ID = '66666666-6666-4666-8666-666666666666';
const ADMIN_ID = '77777777-7777-4777-8777-777777777777';

function basePackageRow(overrides: Partial<PackageRowForPublic> = {}): PackageRowForPublic {
  return {
    id: PKG_ID,
    titleAr: 'باقة ٣ شهور',
    titleEn: '3-month package',
    descriptionAr: 'وصف',
    descriptionEn: 'Desc',
    coverId: null,
    grade: 'FIRST_SECONDARY',
    subjectId: SUBJECT_ID,
    teacherId: TEACHER_ID,
    academicYear: '2026/2027',
    term: 1,
    status: 'PUBLISHED',
    pricePiastres: 30000,
    endsAt: new Date('2027-06-30T21:00:00.000Z'),
    subject: { id: SUBJECT_ID, slug: 'physics', nameAr: 'فيزياء', nameEn: 'Physics' },
    teacher: {
      id: TEACHER_ID,
      slug: 't1',
      nameAr: 'أحمد',
      nameEn: 'Ahmed',
      bioAr: null,
      bioEn: null,
    },
    members: [],
    ...overrides,
  };
}

describe('readPackageCover', () => {
  it('serves DB bytes for a published package publicly', async () => {
    const bytes = Uint8Array.from([137, 80, 78, 71]);
    const prisma = {
      coursePackage: {
        findUnique: vi.fn().mockResolvedValue({
          id: PKG_ID,
          status: 'PUBLISHED',
          cover: { id: COVER_ID, mime: 'image/png', bytes, storageKey: null },
        }),
      },
    } as unknown as PrismaClient;

    const result = await readPackageCover(prisma, PKG_ID, false);
    expect(result.mime).toBe('image/png');
    expect(result.bytes).toEqual(bytes);
  });

  it('hides draft and archived package covers from public reads but allows admin reads', async () => {
    const bytes = Uint8Array.from([255, 216, 255]);
    for (const status of ['DRAFT', 'ARCHIVED']) {
      const prisma = {
        coursePackage: {
          findUnique: vi.fn().mockResolvedValue({
            id: PKG_ID,
            status,
            cover: { id: COVER_ID, mime: 'image/jpeg', bytes, storageKey: null },
          }),
        },
      } as unknown as PrismaClient;

      await expect(readPackageCover(prisma, PKG_ID, false)).rejects.toMatchObject({ status: 404 });
      const adminRes = await readPackageCover(prisma, PKG_ID, true);
      expect(adminRes.mime).toBe('image/jpeg');
      expect(adminRes.bytes).toEqual(bytes);
    }
  });

  it('rejects invalid UUID with 400 and returns 404 when package has no cover or missing storage client', async () => {
    const prismaNoCover = {
      coursePackage: {
        findUnique: vi.fn().mockResolvedValue({
          id: PKG_ID,
          status: 'PUBLISHED',
          cover: null,
        }),
      },
    } as unknown as PrismaClient;

    await expect(readPackageCover(prismaNoCover, 'not-a-uuid', false)).rejects.toMatchObject({
      status: 400,
    });
    await expect(readPackageCover(prismaNoCover, PKG_ID, false)).rejects.toMatchObject({
      status: 404,
    });

    const prismaStorageOnly = {
      coursePackage: {
        findUnique: vi.fn().mockResolvedValue({
          id: PKG_ID,
          status: 'PUBLISHED',
          cover: { id: COVER_ID, mime: 'image/png', bytes: null, storageKey: 'covers/pkg-1.png' },
        }),
      },
    } as unknown as PrismaClient;

    await expect(readPackageCover(prismaStorageOnly, PKG_ID, false, null)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('reads cover bytes from R2 storage when storageKey is present', async () => {
    const stored = Uint8Array.from([1, 2, 3, 4]);
    const getObject = vi.fn().mockResolvedValue({ body: stored, contentType: 'image/png' });
    const prisma = {
      coursePackage: {
        findUnique: vi.fn().mockResolvedValue({
          id: PKG_ID,
          status: 'PUBLISHED',
          cover: { id: COVER_ID, mime: 'image/png', bytes: null, storageKey: 'covers/pkg-1.png' },
        }),
      },
    } as unknown as PrismaClient;

    const res = await readPackageCover(prisma, PKG_ID, false, { getObject });
    expect(getObject).toHaveBeenCalledWith('covers/pkg-1.png');
    expect(res.bytes).toEqual(stored);
  });
});

describe('cleanupUnusedCover (hard delete D1 + R2)', () => {
  it('deletes R2 object and CourseCover row when unreferenced', async () => {
    const deleteObject = vi.fn().mockResolvedValue(undefined);
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      course: { count: vi.fn().mockResolvedValue(0) },
      coursePackage: { count: vi.fn().mockResolvedValue(0) },
      courseCover: {
        findUnique: vi.fn().mockResolvedValue({ storageKey: 'covers/old-pkg.jpg' }),
        deleteMany,
      },
    } as unknown as PrismaClient;

    const deleted = await cleanupUnusedCover(prisma, COVER_ID, { deleteObject });
    expect(deleted).toBe(true);
    expect(deleteObject).toHaveBeenCalledWith('covers/old-pkg.jpg');
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: COVER_ID } });
  });

  it('does NOT delete cover if still referenced by a course or package', async () => {
    const deleteObject = vi.fn().mockResolvedValue(undefined);
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      course: { count: vi.fn().mockResolvedValue(1) },
      coursePackage: { count: vi.fn().mockResolvedValue(0) },
      courseCover: {
        findUnique: vi.fn().mockResolvedValue({ storageKey: 'covers/shared.jpg' }),
        deleteMany,
      },
    } as unknown as PrismaClient;

    const deleted = await cleanupUnusedCover(prisma, COVER_ID, { deleteObject });
    expect(deleted).toBe(false);
    expect(deleteObject).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });
});

describe('savePackage cover validation ordering & deletePackage cleanup', () => {
  it('rejects invalid coverImage with 400 BEFORE any PackageMember mutation', async () => {
    const memberUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const coverCreate = vi.fn().mockResolvedValue({ id: NEW_COVER_ID });
    const prisma = {
      coursePackage: {
        findUnique: vi.fn().mockResolvedValue({
          ...basePackageRow({ coverId: COVER_ID }),
          version: 1,
          mixedScope: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          members: [
            {
              position: 1,
              teachingMonth: '2026-10',
              courseId: COURSE_ID,
              bindingMode: 'AUTO',
              scopeException: false,
              legacyGrade: null,
              legacySubjectId: null,
              legacyTeacherId: null,
              legacyAcademicYear: null,
              legacyTerm: null,
              boundAt: new Date(),
              course: null,
            },
            {
              position: 2,
              teachingMonth: '2026-11',
              courseId: null,
              bindingMode: 'AUTO',
              scopeException: false,
              legacyGrade: null,
              legacySubjectId: null,
              legacyTeacherId: null,
              legacyAcademicYear: null,
              legacyTerm: null,
              boundAt: null,
              course: null,
            },
            {
              position: 3,
              teachingMonth: '2026-12',
              courseId: null,
              bindingMode: 'AUTO',
              scopeException: false,
              legacyGrade: null,
              legacySubjectId: null,
              legacyTeacherId: null,
              legacyAcademicYear: null,
              legacyTerm: null,
              boundAt: null,
              course: null,
            },
          ],
        }),
      },
      subject: { findUnique: vi.fn().mockResolvedValue({ id: SUBJECT_ID, active: true }) },
      teacher: { findUnique: vi.fn().mockResolvedValue({ id: TEACHER_ID, active: true }) },
      packageMember: { updateMany: memberUpdateMany },
      courseCover: { create: coverCreate },
    } as unknown as PrismaClient;

    await expect(
      savePackage(prisma, ADMIN_ID, PKG_ID, {
        expectedVersion: 1,
        status: 'DRAFT',
        titleAr: 'باقة',
        titleEn: 'Pkg',
        descriptionAr: 'وصف',
        descriptionEn: 'Desc',
        pricePiastres: 10000,
        endsAt: '2027-06-30T21:00:00+03:00',
        grade: 'FIRST_SECONDARY',
        subjectId: SUBJECT_ID,
        teacherId: TEACHER_ID,
        academicYear: '2026/2027',
        term: 1,
        slots: [
          { teachingMonth: '2026-10' },
          { teachingMonth: '2026-11' },
          { teachingMonth: '2026-12' },
        ],
        coverImage: { filename: 'bad.gif', mime: 'image/gif', base64: 'R0lGODlh' },
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    expect(memberUpdateMany).not.toHaveBeenCalled();
    expect(coverCreate).not.toHaveBeenCalled();
  });

  it('hard-deletes unreferenced cover on deletePackage', async () => {
    const deleteObject = vi.fn().mockResolvedValue(undefined);
    const coverDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      coursePackage: {
        findUnique: vi.fn().mockResolvedValue({
          id: PKG_ID,
          status: 'DRAFT',
          version: 1,
          coverId: COVER_ID,
        }),
        delete: vi.fn().mockResolvedValue({ id: PKG_ID }),
        count: vi.fn().mockResolvedValue(0),
      },
      course: { count: vi.fn().mockResolvedValue(0) },
      packagePurchase: { count: vi.fn().mockResolvedValue(0) },
      courseCover: {
        findUnique: vi.fn().mockResolvedValue({ storageKey: 'covers/deleted-pkg.png' }),
        deleteMany: coverDeleteMany,
      },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
    } as unknown as PrismaClient;

    await deletePackage(prisma, ADMIN_ID, PKG_ID, { deleteObject });
    expect(deleteObject).toHaveBeenCalledWith('covers/deleted-pkg.png');
    expect(coverDeleteMany).toHaveBeenCalledWith({ where: { id: COVER_ID } });
  });
});

describe('publicPackageView coverUrl resolution', () => {
  it('uses the package cover URL when coverId is set', () => {
    const view = publicPackageView(basePackageRow({ coverId: COVER_ID }));
    expect(view.coverUrl).toBe(`/catalog/packages/${PKG_ID}/cover?v=${COVER_ID}`);
  });

  it('skips COMING_SOON slot 1 and falls back to the first AVAILABLE course cover URL', () => {
    const view = publicPackageView(
      basePackageRow({
        coverId: null,
        members: [
          {
            position: 1,
            teachingMonth: '2026-10',
            courseId: null,
            course: null,
          },
          {
            position: 2,
            teachingMonth: '2026-11',
            courseId: COURSE_ID,
            course: {
              id: COURSE_ID,
              slug: 'nov-course',
              titleAr: 'نوفمبر',
              titleEn: 'November',
              coverId: COURSE_COVER_ID,
              courseKind: 'MONTHLY_EXPLANATION',
              status: 'PUBLISHED',
              historical: false,
              revisionOwnerId: null,
              archivedAt: null,
              deletionRequestedAt: null,
              grade: 'FIRST_SECONDARY',
              subjectId: SUBJECT_ID,
              teacherId: TEACHER_ID,
              academicYear: '2026/2027',
              term: 1,
              teachingMonth: '2026-11',
            },
          },
        ],
      }),
    );
    expect(view.coverUrl).toBe(`/catalog/courses/${COURSE_ID}/cover?v=${COURSE_COVER_ID}`);
  });

  it('returns null when neither package nor slots have a cover', () => {
    const view = publicPackageView(basePackageRow({ coverId: null, members: [] }));
    expect(view.coverUrl).toBeNull();
  });
});
