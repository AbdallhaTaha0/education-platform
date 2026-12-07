import { apiFetch } from '../../auth';
import type { PublicSubject, PublicTeacher } from '../catalog/types/models';
export interface SchoolPackage {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  pricePiastres: number;
  endsAt: string;
  version: number;
  grade?: string | null;
  subject?: PublicSubject | null;
  teacher?: PublicTeacher | null;
  available: boolean;
  courses: {
    id: string;
    slug: string;
    titleAr: string;
    titleEn: string;
    position: number;
    published: boolean;
    grade: string | null;
    academicYear: string | null;
    term: number | null;
    teachingMonth: string | null;
    subject?: PublicSubject | null;
    teacher?: PublicTeacher | null;
  }[];
}
export interface AdminPackage {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  pricePiastres: number;
  endsAt: string;
  version: number;
  status: string;
  members: { courseId: string; position: number }[];
}
export interface PackageReceipt {
  id: string;
  packageId: string;
  titleAr: string;
  titleEn: string;
  pricePiastres: number;
  endsAt: string;
  createdAt: string;
  items: {
    courseId: string;
    titleAr: string;
    titleEn: string;
    position: number;
    subjectId?: string | null;
    subjectNameAr?: string | null;
    subjectNameEn?: string | null;
    teacherId?: string | null;
    teacherNameAr?: string | null;
    teacherNameEn?: string | null;
  }[];
}
export async function publicPackages(): Promise<SchoolPackage[]> {
  return (
    await apiFetch<{ data: { packages: SchoolPackage[] } }>('/catalog/packages', {
      retryOnAuth: false,
    })
  ).data.packages;
}
export async function adminPackages(): Promise<AdminPackage[]> {
  return (
    await apiFetch<{ data: { packages: AdminPackage[] } }>('/admin/catalog/packages', {
      retryOnAuth: true,
    })
  ).data.packages;
}
export async function saveSchoolPackage(
  id: string | null,
  body: Record<string, unknown>,
): Promise<void> {
  await apiFetch(
    id ? `/admin/catalog/packages/${encodeURIComponent(id)}` : '/admin/catalog/packages',
    { method: id ? 'PATCH' : 'POST', retryOnAuth: false, body },
  );
}
export async function packageReview(id: string) {
  return (
    await apiFetch<{
      data: {
        packageId: string;
        version: number;
        pricePiastres: number;
        endsAt: string;
        warnings: { code: string; courseIds: string[] }[];
      };
    }>(`/wallet/packages/${encodeURIComponent(id)}/review`, { retryOnAuth: true })
  ).data;
}
export async function buySchoolPackage(
  packageId: string,
  expectedVersion: number,
  idempotencyKey: string,
  couponCode?: string,
): Promise<PackageReceipt> {
  return (
    await apiFetch<{ data: PackageReceipt }>('/wallet/package-purchases', {
      method: 'POST',
      retryOnAuth: false,
      body: {
        packageId,
        expectedVersion,
        idempotencyKey,
        ...(couponCode ? { couponCode } : {}),
      },
    })
  ).data;
}
export async function packageHistory(): Promise<PackageReceipt[]> {
  return (
    await apiFetch<{ data: { purchases: PackageReceipt[] } }>('/wallet/package-purchases', {
      retryOnAuth: true,
    })
  ).data.purchases;
}
export async function packageHistoryPage(page: number, pageSize: number) {
  return (await apiFetch<{ data: { purchases: PackageReceipt[]; pagination: import('../../components/ui/Pagination').PageInfo } }>(`/wallet/package-purchases?page=${page}&pageSize=${pageSize}`, { retryOnAuth: true })).data;
}
