export const ADMIN_PERMISSIONS = [
  'dashboard.view',
  'analytics.view',
  'security.manage',
  'courses.manage',
  'courses.publish_delete',
  'packages.manage',
  'exams.manage',
  'grading.review',
  'students.view',
  'students.manage',
  'students.enrollments',
  'parent_reports.manage',
  'recharge.review',
  'wallet.adjust',
  'coupons.manage',
  'announcements.send',
  'support.manage',
  'exports.download',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export type AdminPresetKey = 'CONTENT' | 'GRADER' | 'FINANCE' | 'SUPPORT' | 'CUSTOM';

export interface AdminPermissionDescriptor {
  key: AdminPermission;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
}

export interface AdminPermissionGroup {
  id: string;
  labelAr: string;
  labelEn: string;
  permissions: readonly AdminPermissionDescriptor[];
}

export interface AdminPresetDescriptor {
  key: AdminPresetKey;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  permissions: readonly AdminPermission[];
}

export const ADMIN_PERMISSION_GROUPS: readonly AdminPermissionGroup[] = [
  {
    id: 'overview',
    labelAr: 'نظرة عامة والعمليات',
    labelEn: 'Overview & Operations',
    permissions: [
      {
        key: 'dashboard.view',
        labelAr: 'عرض لوحة الملخص',
        labelEn: 'View admin summary',
        descriptionAr: 'رؤية مؤشرات الأداء المسموح بها فقط حسب الصلاحيات الأخرى.',
        descriptionEn: 'See dashboard KPIs filtered to domains this admin can access.',
      },
      {
        key: 'analytics.view',
        labelAr: 'التحليلات والطلاب المعرضون للخطر',
        labelEn: 'Analytics & at-risk radar',
        descriptionAr: 'الاطلاع على تحليلات المنصة وقائمة الطلاب المعرضين للتوقف.',
        descriptionEn: 'View platform analytics and the at-risk students radar.',
      },
      {
        key: 'security.manage',
        labelAr: 'رادار أمان الجلسات',
        labelEn: 'Session anomaly radar',
        descriptionAr: 'مراجعة الجلسات المشبوهة وإرسال التحذيرات أو تجاهل التنبيه.',
        descriptionEn: 'Inspect suspicious sessions, warn students, or dismiss alerts.',
      },
    ],
  },
  {
    id: 'courses',
    labelAr: 'الدورات والمحتوى',
    labelEn: 'Courses & Content',
    permissions: [
      {
        key: 'courses.manage',
        labelAr: 'إدارة الدورات والدروس والمواد',
        labelEn: 'Manage courses & lessons',
        descriptionAr: 'إنشاء وتعديل الدورات والأقسام والدروس والفيديوهات والملفات والمواد والمدرسين.',
        descriptionEn: 'Create and edit courses, sections, lessons, media, materials, subjects, and teachers.',
      },
      {
        key: 'courses.publish_delete',
        labelAr: 'نشر وأرشفة وحذف الدورات',
        labelEn: 'Publish, archive & delete courses',
        descriptionAr: 'تغيير حالة نشر الدورة أو أرشفتها أو حذف الدورات والأقسام والدروس نهائيًا.',
        descriptionEn: 'Publish/archive courses and permanently delete courses, sections, or lessons.',
      },
      {
        key: 'packages.manage',
        labelAr: 'إدارة الباقات',
        labelEn: 'Manage packages',
        descriptionAr: 'إنشاء وتعديل وحذف الباقات الدراسية وأغلفتها.',
        descriptionEn: 'Create, edit, archive, delete packages, and manage covers.',
      },
    ],
  },
  {
    id: 'exams',
    labelAr: 'الامتحانات والتصحيح',
    labelEn: 'Exams & Grading',
    permissions: [
      {
        key: 'exams.manage',
        labelAr: 'إدارة الامتحانات الشاملة',
        labelEn: 'Manage comprehensive exams',
        descriptionAr: 'إنشاء واستيراد ونشر الامتحانات وإدارة لوحة الشرف وتصدير النتائج.',
        descriptionEn: 'Create, import, publish exams, manage leaderboards, and export CSV results.',
      },
      {
        key: 'grading.review',
        labelAr: 'تصحيح الواجبات والأسئلة المقالية',
        labelEn: 'Grade homework & essays',
        descriptionAr: 'الوصول إلى طابور المراجعة وتصحيح إجابات الواجبات والامتحانات الشاملة.',
        descriptionEn: 'Claim and grade pending homework reviews and exam essay attempts.',
      },
    ],
  },
  {
    id: 'students',
    labelAr: 'الطلاب والتقارير',
    labelEn: 'Students & Reports',
    permissions: [
      {
        key: 'students.view',
        labelAr: 'عرض الطلاب وبياناتهم',
        labelEn: 'View students & rosters',
        descriptionAr: 'البحث في دليل الطلاب وعرض الملف الشخصي والأجهزة والمشاهدات.',
        descriptionEn: 'Search student directory, view profiles, course rosters, devices, and video views.',
      },
      {
        key: 'students.manage',
        labelAr: 'إدارة حسابات الطلاب والأجهزة',
        labelEn: 'Manage student accounts & devices',
        descriptionAr: 'تعديل بيانات الطالب وتجميد الحساب وإعادة تعيين كلمة المرور وفك ربط الأجهزة وحصة التدريب.',
        descriptionEn: 'Edit profiles, freeze/unfreeze accounts, reset passwords, release devices, and manage quotas.',
      },
      {
        key: 'students.enrollments',
        labelAr: 'إدارة اشتراكات الطلاب',
        labelEn: 'Manage student enrollments',
        descriptionAr: 'منح أو تعديل أو سحب صلاحية دخول الطلاب للدورات.',
        descriptionEn: 'Grant, update, and revoke student course subscriptions.',
      },
      {
        key: 'parent_reports.manage',
        labelAr: 'تقارير أولياء الأمور',
        labelEn: 'Parent reports & share links',
        descriptionAr: 'إنشاء تقارير واتساب لأولياء الأمور وإدارة روابط المشاركة.',
        descriptionEn: 'Generate WhatsApp parent reports and manage shareable report links.',
      },
    ],
  },
  {
    id: 'payments',
    labelAr: 'الشحن والمحفظة والكوبونات',
    labelEn: 'Payments, Wallet & Coupons',
    permissions: [
      {
        key: 'recharge.review',
        labelAr: 'مراجعة طلبات الشحن',
        labelEn: 'Review recharge requests',
        descriptionAr: 'رؤية طلبات الشحن وإيصالات الدفع والموافقة عليها أو رفضها.',
        descriptionEn: 'Inspect recharge queue and proofs, and approve or reject requests.',
      },
      {
        key: 'wallet.adjust',
        labelAr: 'تعديل رصيد المحفظة يدويًا',
        labelEn: 'Manual wallet adjustments',
        descriptionAr: 'إضافة أو خصم رصيد من محفظة الطالب وعرض سجل الحركات.',
        descriptionEn: 'Manually credit or debit student wallets and inspect wallet ledgers.',
      },
      {
        key: 'coupons.manage',
        labelAr: 'إدارة الكوبونات',
        labelEn: 'Manage coupons',
        descriptionAr: 'إنشاء وتعديل وحذف كوبونات الخصم ومشاهدة الاستخدامات.',
        descriptionEn: 'Create, edit, delete promo coupons and view redemptions.',
      },
    ],
  },
  {
    id: 'comms',
    labelAr: 'التواصل والتصدير',
    labelEn: 'Communications & Exports',
    permissions: [
      {
        key: 'announcements.send',
        labelAr: 'إرسال الإعلانات للطلاب',
        labelEn: 'Send announcements',
        descriptionAr: 'إرسال إشعارات وإعلانات جماعية للطلاب.',
        descriptionEn: 'Broadcast notifications and announcements to students.',
      },
      {
        key: 'support.manage',
        labelAr: 'إدارة بيانات الدعم والسياسات',
        labelEn: 'Support settings & policies',
        descriptionAr: 'تعديل بيانات التواصل للدعم الفني ومراجعة صفحات السياسات.',
        descriptionEn: 'Update public support contact details and review policy pages.',
      },
      {
        key: 'exports.download',
        labelAr: 'تصدير ملفات CSV',
        labelEn: 'Export CSV reports',
        descriptionAr: 'تحميل تقارير CSV للمجالات المسموح بها لهذا الحساب فقط.',
        descriptionEn: 'Download CSV exports restricted to domains this admin can already access.',
      },
    ],
  },
];

export const ADMIN_PRESETS: readonly AdminPresetDescriptor[] = [
  {
    key: 'CONTENT',
    labelAr: 'مدير محتوى',
    labelEn: 'Content Manager',
    descriptionAr: 'إدارة الدورات والدروس والباقات والامتحانات بدون نشر/حذف أو مالية.',
    descriptionEn: 'Manage courses, lessons, packages, and exams without publish/delete or finance.',
    permissions: ['dashboard.view', 'courses.manage', 'packages.manage', 'exams.manage'],
  },
  {
    key: 'GRADER',
    labelAr: 'مصحح / مساعد',
    labelEn: 'Grader / TA',
    descriptionAr: 'تصحيح الواجبات والمقالي وعرض الطلاب وتقارير أولياء الأمور.',
    descriptionEn: 'Grade homework & essays, view students, and generate parent reports.',
    permissions: ['dashboard.view', 'grading.review', 'students.view', 'parent_reports.manage'],
  },
  {
    key: 'FINANCE',
    labelAr: 'مسؤول شحن ومالية',
    labelEn: 'Finance Officer',
    descriptionAr: 'مراجعة طلبات الشحن وإدارة الكوبونات بدون تعديل رصيد يدوي أو إعدادات الدفع.',
    descriptionEn: 'Review recharge requests and manage coupons without manual wallet adjustment.',
    permissions: ['dashboard.view', 'recharge.review', 'coupons.manage'],
  },
  {
    key: 'SUPPORT',
    labelAr: 'دعم طلاب',
    labelEn: 'Student Support',
    descriptionAr: 'إدارة حسابات واشتراكات الطلاب وتقارير أولياء الأمور والإعلانات.',
    descriptionEn: 'Manage student accounts, enrollments, parent reports, and announcements.',
    permissions: [
      'dashboard.view',
      'students.view',
      'students.manage',
      'students.enrollments',
      'parent_reports.manage',
      'announcements.send',
    ],
  },
  {
    key: 'CUSTOM',
    labelAr: 'مخصص',
    labelEn: 'Custom',
    descriptionAr: 'اختر أي مجموعة صلاحيات يدويًا.',
    descriptionEn: 'Pick any custom set of permissions manually.',
    permissions: [],
  },
];

export interface AdminPermissionUserLike {
  role: 'STUDENT' | 'ADMIN';
  isSuperAdmin?: boolean;
  adminPreset?: string | null;
  adminTitle?: string | null;
  permissions?: readonly string[];
}

export function isSuperAdmin(user: AdminPermissionUserLike | null | undefined): boolean {
  return Boolean(user && user.role === 'ADMIN' && user.isSuperAdmin);
}

export function hasAdminPermission(
  user: AdminPermissionUserLike | null | undefined,
  required: AdminPermission | readonly AdminPermission[],
): boolean {
  if (!user || user.role !== 'ADMIN') return false;
  if (user.isSuperAdmin) return true;
  const granted = user.permissions ?? [];
  const needed = Array.isArray(required) ? required : [required];
  return needed.some((p) => granted.includes(p));
}

export function presetLabel(preset: string | null | undefined, ar: boolean): string {
  if (preset === 'SUPER_ADMIN') return ar ? 'مسؤول رئيسي' : 'Super Admin';
  const found = ADMIN_PRESETS.find((p) => p.key === preset);
  if (found) return ar ? found.labelAr : found.labelEn;
  return ar ? 'مخصص' : 'Custom';
}

const DEFAULT_ADMIN_ROUTE_CANDIDATES: ReadonlyArray<{
  hash: string;
  superAdminOnly?: boolean;
  permissions?: readonly AdminPermission[];
}> = [
  { hash: '#/admin/summary', permissions: ['dashboard.view'] },
  { hash: '#/admin/catalog', permissions: ['courses.manage', 'courses.publish_delete'] },
  { hash: '#/admin/exams', permissions: ['exams.manage', 'grading.review'] },
  { hash: '#/admin/reviews', permissions: ['grading.review'] },
  { hash: '#/admin/packages', permissions: ['packages.manage'] },
  { hash: '#/admin/students', permissions: ['students.view', 'students.manage', 'students.enrollments', 'parent_reports.manage'] },
  { hash: '#/admin/recharge', permissions: ['recharge.review'] },
  { hash: '#/admin/coupons', permissions: ['coupons.manage'] },
  { hash: '#/admin/announcements', permissions: ['announcements.send'] },
  { hash: '#/admin/analytics', permissions: ['analytics.view'] },
  { hash: '#/admin/analytics?tab=security', permissions: ['security.manage'] },
  { hash: '#/admin/support', permissions: ['support.manage'] },
  { hash: '#/admin/audit', superAdminOnly: true },
  { hash: '#/admin', superAdminOnly: true },
];

export function getDefaultAdminRoute(user: AdminPermissionUserLike | null | undefined): string {
  if (!user || user.role !== 'ADMIN') return '#/dashboard';
  if (user.isSuperAdmin) return '#/admin/summary';
  for (const candidate of DEFAULT_ADMIN_ROUTE_CANDIDATES) {
    if (candidate.superAdminOnly) continue;
    if (candidate.permissions && hasAdminPermission(user, candidate.permissions)) {
      return candidate.hash;
    }
  }
  return '#/account/profile';
}
