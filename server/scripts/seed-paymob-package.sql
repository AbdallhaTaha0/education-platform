-- Reference seed SQL for the 450 EGP TERM_END 3-course package linking the existing live course
-- (9754d04b-5352-4af5-bb7a-fe13eee90d50) + optional static-priced 200 EGP TERM_END course plan.
-- Run ONLY locally during verification; remote production D1 mutation requires explicit Owner Tier 3 approval.

INSERT OR IGNORE INTO "CoursePackage" (
  "id",
  "titleAr",
  "titleEn",
  "descriptionAr",
  "descriptionEn",
  "grade",
  "subjectId",
  "teacherId",
  "academicYear",
  "term",
  "mixedScope",
  "status",
  "pricePiastres",
  "endsAt",
  "version",
  "createdAt",
  "updatedAt"
) VALUES (
  '45000000-0000-4000-8000-000000000001',
  'باقة البرمجة والذكاء الاصطناعي — الترم الثاني (تانية ثانوي)',
  'Programming & AI Term 2 Package (3 Courses)',
  'باقة 3 شهور للترم الثاني 2026/2027 بسعر ثابت 450 جنيه مصري، تشمل الفصل 5 (متاح الآن) + دورتين قادمتين تُفتح تلقائيًا داخل حساب الطالب فور نشرهما.',
  '3-month Term 2 2026/2027 bundle at a fixed 450 EGP price. Includes Chapter 5 (available immediately) plus 2 upcoming courses that unlock automatically upon publish.',
  'SECOND_SECONDARY',
  '10000000-0000-4000-8000-000000000101',
  '10000000-0000-4000-8000-000000000201',
  '2026/2027',
  2,
  0,
  'PUBLISHED',
  45000,
  '2027-06-30T21:59:59.000Z',
  1,
  '2026-12-21T16:00:00.000Z',
  '2026-12-21T16:00:00.000Z'
);

INSERT OR IGNORE INTO "PackageMember" (
  "packageId", "position", "teachingMonth", "courseId", "bindingMode", "scopeException", "boundAt"
) VALUES
  ('45000000-0000-4000-8000-000000000001', 1, '2026-12', '9754d04b-5352-4af5-bb7a-fe13eee90d50', 'AUTO', 0, '2026-12-21T16:00:00.000Z'),
  ('45000000-0000-4000-8000-000000000001', 2, '2027-01', NULL, 'AUTO', 0, NULL),
  ('45000000-0000-4000-8000-000000000001', 3, '2027-02', NULL, 'AUTO', 0, NULL);

-- Optional static-priced TERM_END plan on the existing course (200 EGP).
-- Note: Replace or remove if the existing 0 EGP free plan should remain the sole plan.
INSERT OR IGNORE INTO "SubscriptionPlan" (
  "id", "courseId", "currentPricePiastres", "previousPricePiastres", "durationDays", "accessMode", "accessEndsAt", "createdAt", "updatedAt"
) VALUES (
  '20000000-0000-4000-8000-000000000001',
  '9754d04b-5352-4af5-bb7a-fe13eee90d50',
  20000,
  NULL,
  NULL,
  'TERM_END',
  '2027-06-30T21:59:59.000Z',
  '2026-12-21T16:00:00.000Z',
  '2026-12-21T16:00:00.000Z'
);
