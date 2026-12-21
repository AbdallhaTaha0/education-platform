import { apiFetch } from '../../auth';
import type { PublicSubject, PublicTeacher } from '../catalog/types/models';

export interface PackageSlotCourse {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  coverUrl?: string | null;
}

export interface PackageSlotView {
  position: number;
  teachingMonth: string;
  state: 'AVAILABLE' | 'COMING_SOON';
  course?: PackageSlotCourse | null;
}

export interface SchoolPackageLegacyCourse {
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
}

export interface SchoolPackage {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  coverUrl?: string | null;
  pricePiastres: number;
  endsAt: string;
  version?: number;
  grade?: string | null;
  subject?: PublicSubject | null;
  teacher?: PublicTeacher | null;
  academicYear?: string | null;
  term?: number | null;
  available: boolean;
  presale?: boolean;
  savingsPiastres?: number;
  slots?: PackageSlotView[];
  courses?: SchoolPackageLegacyCourse[];
}

export interface AdminPackageSlot {
  position: number;
  teachingMonth: string;
  bindingMode: 'AUTO' | 'MANUAL';
  state: 'BOUND' | 'COMING_SOON';
  scopeException?: boolean;
  boundAt?: string | null;
  course?: {
    id: string;
    titleAr: string;
    titleEn: string;
    status: string;
  } | null;
}

export interface AdminPackage {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  coverUrl?: string | null;
  pricePiastres: number;
  endsAt: string;
  version: number;
  status: string;
  grade?: string | null;
  subjectId?: string | null;
  teacherId?: string | null;
  academicYear?: string | null;
  term?: number | null;
  mixedScope?: boolean;
  subject?: Pick<PublicSubject, 'id' | 'slug' | 'nameAr' | 'nameEn'> | null;
  teacher?: Pick<PublicTeacher, 'id' | 'slug' | 'nameAr' | 'nameEn'> | null;
  existingPurchaseCount?: number;
  slots?: AdminPackageSlot[];
  members?: { courseId: string | null; position: number }[];
  createdAt?: string;
  updatedAt?: string;
}

export type PackageReceiptItemState = 'FULFILLED' | 'PENDING' | 'EXPIRED';

export interface PackageReceiptItem {
  courseId: string | null;
  slug?: string | null;
  titleAr: string | null;
  titleEn: string | null;
  position: number;
  teachingMonth?: string | null;
  state?: PackageReceiptItemState;
  fulfilledAt?: string | null;
  subjectId?: string | null;
  subjectNameAr?: string | null;
  subjectNameEn?: string | null;
  teacherId?: string | null;
  teacherNameAr?: string | null;
  teacherNameEn?: string | null;
}

export interface PackageReceipt {
  id: string;
  packageId: string;
  version?: number;
  titleAr: string;
  titleEn: string;
  pricePiastres: number;
  endsAt: string;
  createdAt: string;
  completedAt?: string | null;
  items: PackageReceiptItem[];
}

export interface PackageReviewResult {
  packageId: string;
  version: number;
  pricePiastres: number;
  effectivePricePiastres?: number;
  discountPiastres?: number;
  endsAt: string;
  presale?: boolean;
  slots?: PackageSlotView[];
  existingAccess?: { courseIds: string[] };
  coveredSlotPositions?: number[];
  warnings: { code: string; courseIds: string[] }[];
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
): Promise<AdminPackage | undefined> {
  const res = await apiFetch<{ data?: { package?: AdminPackage } }>(
    id ? `/admin/catalog/packages/${encodeURIComponent(id)}` : '/admin/catalog/packages',
    { method: id ? 'PATCH' : 'POST', retryOnAuth: false, body },
  );
  return res?.data?.package;
}

export async function deleteSchoolPackage(id: string): Promise<void> {
  await apiFetch(`/admin/catalog/packages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    retryOnAuth: false,
  });
}

export async function packageReview(id: string, couponCode?: string): Promise<PackageReviewResult> {
  const qs = couponCode ? `?couponCode=${encodeURIComponent(couponCode)}` : '';
  return (
    await apiFetch<{ data: PackageReviewResult }>(
      `/wallet/packages/${encodeURIComponent(id)}/review${qs}`,
      { retryOnAuth: true },
    )
  ).data;
}

export async function buySchoolPackage(
  packageId: string,
  expectedVersion: number,
  idempotencyKey: string,
  couponCode?: string,
  confirmGradeMismatch?: boolean,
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
        ...(confirmGradeMismatch ? { confirmGradeMismatch: true } : {}),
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
  return (
    await apiFetch<{
      data: {
        purchases: PackageReceipt[];
        pagination: import('../../components/ui/Pagination').PageInfo;
      };
    }>(`/wallet/package-purchases?page=${page}&pageSize=${pageSize}`, { retryOnAuth: true })
  ).data;
}
