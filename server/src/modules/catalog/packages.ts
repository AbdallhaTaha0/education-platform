import type { PrismaClient } from '@prisma/client';
import { withEntityLocks } from '../../infra/locks-do.js';
import { ApiError } from '../identity/errors.js';
import { audit } from './audit.js';
import { cairoDeadline, invalid } from './academic.js';
import { lockCourseRowShared } from './locks.js';
import { assertUuid, nonBlankString, rejectUnknownFields, validatePrice } from './validation.js';
import { pageInfo, type ListPage } from '../../list-pagination.js';
import type { TxClient } from './types.js';

const fields = new Set([
  'titleAr',
  'titleEn',
  'descriptionAr',
  'descriptionEn',
  'pricePiastres',
  'endsAt',
  'courseIds',
  'status',
  'expectedVersion',
]);
export const memberInclude = {
  members: {
    orderBy: { position: 'asc' as const },
    include: { course: { include: { subject: true, teacher: true } } },
  },
};

export async function lockPackage(tx: TxClient, id: string) {
  const row = await tx.coursePackage.findUnique({ where: { id }, include: memberInclude });
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Package not found.');
  return row;
}

export function memberIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length !== 3) invalid('courseIds');
  const ids = raw.map((id) => assertUuid(id, 'courseIds'));
  if (new Set(ids).size !== 3) invalid('courseIds');
  return ids;
}

export async function lockedMembers(tx: TxClient, ids: string[], published: boolean) {
  for (const id of [...ids].sort()) await lockCourseRowShared(tx, id);
  const rows = await tx.course.findMany({
    where: { id: { in: ids } },
    include: { subject: true, teacher: true },
  });
  if (
    rows.length !== 3 ||
    rows.some(
      (c) =>
        c.courseKind !== 'MONTHLY_EXPLANATION' ||
        !c.grade ||
        !c.academicYear ||
        !c.teachingMonth ||
        c.deletionRequestedAt !== null ||
        c.status === 'ARCHIVED',
    )
  ) {
    throw new ApiError(409, 'PACKAGE_UNAVAILABLE', 'Three available monthly courses are required.');
  }
  if (rows.some((c) => !c.subjectId || !c.subject?.active)) {
    throw new ApiError(
      409,
      'PACKAGE_UNAVAILABLE',
      'All package courses must have an active subject.',
    );
  }
  if (rows.some((c) => !c.teacherId || !c.teacher?.active)) {
    throw new ApiError(
      409,
      'PACKAGE_UNAVAILABLE',
      'All package courses must have an active teacher.',
    );
  }
  if (new Set(rows.map((course) => course.grade)).size !== 1) {
    throw new ApiError(409, 'PACKAGE_GRADE_MISMATCH', 'All package courses must be from the same grade.');
  }
  if (new Set(rows.map((course) => course.subjectId)).size !== 1) {
    throw new ApiError(
      409,
      'PACKAGE_SUBJECT_MISMATCH',
      'All package courses must be from the same subject.',
    );
  }
  if (new Set(rows.map((course) => course.teacherId)).size !== 1) {
    throw new ApiError(
      409,
      'PACKAGE_TEACHER_MISMATCH',
      'All package courses must be from the same teacher.',
    );
  }
  // Callers may permit presales under D27; this never releases protected content.
  if (published && rows.some((c) => c.status !== 'PUBLISHED'))
    throw new ApiError(409, 'PACKAGE_UNAVAILABLE', 'All package members must be published.');
  return ids.map((id) => rows.find((c) => c.id === id)!);
}

export async function savePackage(
  prisma: PrismaClient,
  actorId: string,
  id: string | null,
  raw: unknown,
) {
  rejectUnknownFields(raw, fields);
  const body = raw as Record<string, unknown>;
  if (id) assertUuid(id);
  const lockKey = id ? `package:${id}` : 'packages:create';
  const requestedCourseIds = Array.isArray(body.courseIds)
    ? body.courseIds.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : [];
  const existingCourseIds =
    id && typeof prisma.packageMember?.findMany === 'function'
      ? (await prisma.packageMember.findMany({ where: { packageId: id }, select: { courseId: true } })).map(
          (m) => m.courseId,
        )
      : [];
  const lockKeys = [
    lockKey,
    ...[...new Set([...requestedCourseIds, ...existingCourseIds])].map((cid) => `course:${cid}`),
  ];
  return withEntityLocks(lockKeys, () =>
    prisma.$transaction(async (tx) => {
    const prior = id ? await lockPackage(tx, id) : null;
    if (prior && body.expectedVersion !== prior.version)
      throw new ApiError(409, 'OFFER_CHANGED', 'Review the latest package version.');
    if (!prior && body.expectedVersion !== undefined) invalid('expectedVersion');
    const value = (key: string) =>
      body[key] === undefined
        ? (prior as unknown as Record<string, unknown> | null)?.[key]
        : body[key];
    const status = value('status') ?? 'DRAFT';
    if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(String(status))) invalid('status');
    const ids =
      body.courseIds === undefined && prior
        ? prior.members.map((m) => m.courseId)
        : memberIds(body.courseIds);
    const archiveOnly = prior !== null && status === 'ARCHIVED' && body.courseIds === undefined;
    if (!archiveOnly) {
      if (ids.length !== 3) invalid('courseIds');
      await lockedMembers(tx, ids, false);
    }
    const endsAt = body.endsAt === undefined && prior ? prior.endsAt : cairoDeadline(body.endsAt);
    if (status === 'PUBLISHED' && endsAt <= new Date())
      throw new ApiError(409, 'OFFER_EXPIRED', 'The package deadline has passed.');
    const data = {
      titleAr: nonBlankString(value('titleAr'), 'titleAr', 300),
      titleEn: nonBlankString(value('titleEn'), 'titleEn', 300),
      descriptionAr: nonBlankString(value('descriptionAr'), 'descriptionAr', 5000),
      descriptionEn: nonBlankString(value('descriptionEn'), 'descriptionEn', 5000),
      pricePiastres: validatePrice(value('pricePiastres'), 'pricePiastres'),
      endsAt,
      status: String(status),
    };
    let saved: { id: string; version: number; status: string };
    if (prior) {
      const updated = await tx.coursePackage.updateMany({
        where: { id: prior.id, version: prior.version },
        data: { ...data, version: { increment: 1 }, updatedAt: new Date() },
      });
      if (updated.count === 0) {
        throw new ApiError(409, 'OFFER_CHANGED', 'Review the latest package version.');
      }
      saved = { id: prior.id, version: prior.version + 1, status: data.status };
    } else {
      saved = await tx.coursePackage.create({ data });
    }
    if (!prior || body.courseIds !== undefined) {
      const previousMembers = prior
        ? prior.members.map((m) => ({ packageId: prior.id, courseId: m.courseId, position: m.position }))
        : [];
      if (prior) await tx.packageMember.deleteMany({ where: { packageId: prior.id } });
      try {
        await tx.packageMember.createMany({
          data: ids.map((courseId, i) => ({ packageId: saved.id, courseId, position: i + 1 })),
        });
      } catch (err) {
        if (previousMembers.length > 0) {
          await tx.packageMember.createMany({ data: previousMembers }).catch(() => undefined);
        }
        throw err;
      }
    }
    await audit(tx, {
      actorUserId: actorId,
      action: prior ? 'PACKAGE_UPDATED' : 'PACKAGE_CREATED',
      entityType: 'CoursePackage',
      entityId: saved.id,
      metadata: { version: saved.version, courseIds: ids, status: saved.status },
    });
    return tx.coursePackage.findUniqueOrThrow({ where: { id: saved.id }, include: memberInclude });
    }),
  );
}

export function publicPackage(row: Awaited<ReturnType<typeof lockPackage>>) {
  const homogeneousGrade = new Set(row.members.map((m) => m.course.grade)).size === 1;
  const homogeneousSubject =
    new Set(row.members.map((m) => m.course.subjectId)).size === 1 &&
    row.members.every((m) => Boolean(m.course.subjectId && m.course.subject));
  const homogeneousTeacher =
    new Set(row.members.map((m) => m.course.teacherId)).size === 1 &&
    row.members.every((m) => Boolean(m.course.teacherId && m.course.teacher));
  const first = row.members[0]?.course ?? null;
  const mapSubject = (s: { id: string; slug: string; nameAr: string; nameEn: string } | null) =>
    s ? { id: s.id, slug: s.slug, nameAr: s.nameAr, nameEn: s.nameEn } : null;
  const mapTeacher = (
    t: {
      id: string;
      slug: string;
      nameAr: string;
      nameEn: string;
      bioAr: string | null;
      bioEn: string | null;
    } | null,
  ) =>
    t
      ? {
          id: t.id,
          slug: t.slug,
          nameAr: t.nameAr,
          nameEn: t.nameEn,
          bioAr: t.bioAr,
          bioEn: t.bioEn,
        }
      : null;

  return {
    id: row.id,
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    pricePiastres: row.pricePiastres,
    endsAt: row.endsAt.toISOString(),
    version: row.version,
    grade: homogeneousGrade && first ? first.grade : null,
    subject: homogeneousSubject && first ? mapSubject(first.subject) : null,
    teacher: homogeneousTeacher && first ? mapTeacher(first.teacher) : null,
    available:
      row.status === 'PUBLISHED' &&
      row.endsAt > new Date() &&
      row.members.length === 3 &&
      homogeneousGrade &&
      homogeneousSubject &&
      homogeneousTeacher &&
      row.members.every(
        (m) =>
          m.course.status !== 'ARCHIVED' &&
          m.course.courseKind === 'MONTHLY_EXPLANATION' &&
          m.course.deletionRequestedAt === null,
      ),
    courses: row.members
      .filter((m) => m.course.status !== 'ARCHIVED' && m.course.deletionRequestedAt === null)
      .map((m) => ({
        id: m.course.id,
        slug: m.course.slug,
        titleAr: m.course.titleAr,
        titleEn: m.course.titleEn,
        position: m.position,
        published: m.course.status === 'PUBLISHED',
        grade: m.course.grade,
        academicYear: m.course.academicYear,
        term: m.course.term,
        teachingMonth: m.course.teachingMonth,
        subject: mapSubject(m.course.subject),
        teacher: mapTeacher(m.course.teacher),
      })),
  };
}

export async function listPackages(
  prisma: PrismaClient,
  admin = false,
  paging?: Pick<ListPage, 'page' | 'pageSize'>,
) {
  const rows = await prisma.coursePackage.findMany({
    where: admin ? {} : { status: 'PUBLISHED' },
    include: memberInclude,
    orderBy: { createdAt: 'desc' },
    take: paging ? paging.pageSize : 100,
    ...(paging ? { skip: (paging.page - 1) * paging.pageSize } : {}),
  });
  return admin ? rows : rows.map(publicPackage);
}

export async function listPackagesPage(
  prisma: PrismaClient,
  admin: boolean,
  paging: ListPage,
) {
  const where = admin ? {} : { status: 'PUBLISHED' };
  const total = await prisma.coursePackage.count({ where });
  const pagination = pageInfo(paging, total);
  const packages = await listPackages(prisma, admin, {
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
  return { packages, pagination };
}
