import { getLogger } from '../../logger.js';
import { isSlotBindingValid, type CourseEligibilityCandidate, type SlotIdentity } from './packages-eligibility.js';

export interface PublicSubjectSummary {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
}

export interface PublicTeacherSummary {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  bioAr: string | null;
  bioEn: string | null;
}

export interface PublicSlotCourse {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  coverUrl?: string;
}

export interface PublicSlotView {
  position: number;
  teachingMonth: string;
  state: 'AVAILABLE' | 'COMING_SOON';
  course?: PublicSlotCourse;
}

export interface PublicPackageCourseCompat {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  position: number;
  published: true;
  grade: string | null;
  academicYear: string | null;
  term: number | null;
  teachingMonth: string;
  subject: PublicSubjectSummary | null;
  teacher: PublicTeacherSummary | null;
}

export interface PublicPackageView {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  coverUrl: string | null;
  pricePiastres: number;
  endsAt: string;
  grade: string | null;
  subject: PublicSubjectSummary | null;
  teacher: PublicTeacherSummary | null;
  academicYear: string | null;
  term: number | null;
  available: boolean;
  presale: boolean;
  savingsPiastres?: number;
  slots: PublicSlotView[];
  courses: PublicPackageCourseCompat[];
}

export interface PackageRowCourse extends CourseEligibilityCandidate {
  slug: string;
  titleAr: string;
  titleEn: string;
  coverId?: string | null;
  subject?: (PublicSubjectSummary & { active?: boolean }) | null;
  teacher?: (PublicTeacherSummary & { active?: boolean }) | null;
  plans?: Array<{ currentPricePiastres: number }>;
}

export interface PackageRowMember extends SlotIdentity {
  courseId: string | null;
  bindingMode?: string;
  boundAt?: Date | null;
  course?: PackageRowCourse | null;
}

export interface PackageRowForPublic {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  coverId?: string | null;
  grade: string | null;
  subjectId: string | null;
  teacherId: string | null;
  academicYear: string | null;
  term: number | null;
  status: string;
  pricePiastres: number;
  endsAt: Date;
  subject?: (PublicSubjectSummary & { active?: boolean }) | null;
  teacher?: (PublicTeacherSummary & { active?: boolean }) | null;
  members: PackageRowMember[];
}

function mapSubject(s: PublicSubjectSummary | null | undefined): PublicSubjectSummary | null {
  return s ? { id: s.id, slug: s.slug, nameAr: s.nameAr, nameEn: s.nameEn } : null;
}

function mapTeacher(t: PublicTeacherSummary | null | undefined): PublicTeacherSummary | null {
  return t
    ? {
        id: t.id,
        slug: t.slug,
        nameAr: t.nameAr,
        nameEn: t.nameEn,
        bioAr: t.bioAr ?? null,
        bioEn: t.bioEn ?? null,
      }
    : null;
}

/**
 * Single allowlisted slot projection used across public API, SSR, and review.
 * Re-validates the full 7-condition ELIGIBLE / VALID(slot) predicate on read.
 */
export function publicSlotView(
  pkg: Pick<PackageRowForPublic, 'grade' | 'subjectId' | 'teacherId' | 'academicYear' | 'term'>,
  slot: PackageRowMember,
): PublicSlotView {
  const course = slot.course ?? null;
  const valid = isSlotBindingValid(pkg, slot, course);
  if (!valid || !course) {
    return {
      position: slot.position,
      teachingMonth: slot.teachingMonth,
      state: 'COMING_SOON',
    };
  }
  const view: PublicSlotCourse = {
    id: course.id,
    slug: course.slug,
    titleAr: course.titleAr,
    titleEn: course.titleEn,
    ...(course.coverId ? { coverUrl: `/api/catalog/courses/${course.id}/cover?v=${course.coverId}` } : {}),
  };
  return {
    position: slot.position,
    teachingMonth: slot.teachingMonth,
    state: 'AVAILABLE',
    course: view,
  };
}

/**
 * Single allowlisted package projection used by GET /catalog/packages,
 * GET /catalog/packages/:id, SSR /ar|en/package/:id, /ar|en/courses, and /sitemap.xml.
 * Omits version, bindingMode, overrideCourseId, scopeException, and mixedScope.
 */
export function publicPackageView(row: PackageRowForPublic, now: Date = new Date()): PublicPackageView {
  const orderedMembers = [...row.members].sort((a, b) => a.position - b.position);
  const slots = orderedMembers.map((m) => publicSlotView(row, m));
  const presale = slots.some((s) => s.state === 'COMING_SOON');
  const subjectActive = row.subject ? row.subject.active !== false : false;
  const teacherActive = row.teacher ? row.teacher.active !== false : false;
  const available = row.status === 'PUBLISHED' && row.endsAt > now && subjectActive && teacherActive;

  let savingsPiastres: number | undefined;
  if (orderedMembers.length === 3 && slots.every((s) => s.state === 'AVAILABLE')) {
    let totalStandalone = 0;
    let allPriced = true;
    for (const m of orderedMembers) {
      const plans = m.course?.plans ?? [];
      if (plans.length === 0) {
        allPriced = false;
        break;
      }
      totalStandalone += Math.min(...plans.map((p) => p.currentPricePiastres));
    }
    if (allPriced && totalStandalone - row.pricePiastres > 0) {
      savingsPiastres = totalStandalone - row.pricePiastres;
    }
  }

  const courses: PublicPackageCourseCompat[] = [];
  for (let i = 0; i < orderedMembers.length; i += 1) {
    const member = orderedMembers[i]!;
    const slot = slots[i]!;
    if (slot.state !== 'AVAILABLE' || !member.course) continue;
    courses.push({
      id: member.course.id,
      slug: member.course.slug,
      titleAr: member.course.titleAr,
      titleEn: member.course.titleEn,
      position: member.position,
      published: true,
      grade: member.course.grade,
      academicYear: member.course.academicYear,
      term: member.course.term,
      teachingMonth: member.teachingMonth,
      subject: mapSubject(member.course.subject ?? row.subject),
      teacher: mapTeacher(member.course.teacher ?? row.teacher),
    });
  }

  const rawFallbackCoverUrl =
    slots.find((s) => s.state === 'AVAILABLE' && s.course?.coverUrl)?.course?.coverUrl ?? null;
  const fallbackCourseCoverUrl = rawFallbackCoverUrl
    ? rawFallbackCoverUrl.replace(/^\/api(?=\/)/, '')
    : null;
  const coverUrl = row.coverId
    ? `/catalog/packages/${row.id}/cover?v=${row.coverId}`
    : fallbackCourseCoverUrl;

  return {
    id: row.id,
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    coverUrl,
    pricePiastres: row.pricePiastres,
    endsAt: row.endsAt.toISOString(),
    grade: row.grade,
    subject: mapSubject(row.subject),
    teacher: mapTeacher(row.teacher),
    academicYear: row.academicYear,
    term: row.term,
    available,
    presale,
    ...(savingsPiastres !== undefined ? { savingsPiastres } : {}),
    slots,
    courses,
  };
}

type EdgeCachePurger = (packageIds: readonly string[]) => Promise<void>;
let edgeCachePurger: EdgeCachePurger | null = null;

export function setPackageEdgeCachePurger(purger: EdgeCachePurger | null): void {
  edgeCachePurger = purger;
}

/** Best-effort purge of public package API & SSR cache entries. */
export async function purgePackageEdgeCaches(packageIds: readonly string[]): Promise<void> {
  if (!edgeCachePurger) return;
  try {
    await edgeCachePurger([...new Set(packageIds.filter(Boolean))]);
  } catch (err) {
    getLogger().warn({ err, count: packageIds.length }, 'package_edge_cache_purge_failed');
  }
}

type BackgroundRunner = (promise: Promise<unknown>) => void;
let packageBackgroundRunner: BackgroundRunner | null = null;

export function setPackageBackgroundRunner(runner: BackgroundRunner | null): void {
  packageBackgroundRunner = runner;
}

/**
 * Run a post-commit package lifecycle hook.
 * On Cloudflare Workers this delegates to `ctx.waitUntil` without blocking HTTP.
 * Outside Workers (Node/tests) it awaits safely so tests observe deterministic state.
 * Never throws into the caller.
 */
export async function schedulePackageHook(
  label: string,
  fn: () => Promise<unknown>,
): Promise<void> {
  const safe = (async () => {
    try {
      await fn();
    } catch (err) {
      getLogger().error({ err, hook: label }, 'package_hook_failed');
    }
  })();
  if (packageBackgroundRunner) {
    packageBackgroundRunner(safe);
    return;
  }
  await safe;
}
