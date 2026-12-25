import type { PrismaClient } from '@prisma/client';
import { ApiError } from '../../identity/errors.js';
import { COURSE_ELIGIBLE_SELECT } from '../packages-eligibility.js';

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
