export type AuditTone = 'success' | 'danger' | 'info' | 'neutral';

const AUDIT_ACTION_META: Record<string, { ar: string; en: string; tone: AuditTone }> = {
  RECHARGE_SUBMITTED: { ar: 'إرسال طلب شحن', en: 'Recharge submitted', tone: 'info' },
  RECHARGE_APPROVED: { ar: 'اعتماد طلب شحن', en: 'Recharge approved', tone: 'success' },
  RECHARGE_REJECTED: { ar: 'رفض طلب شحن', en: 'Recharge rejected', tone: 'danger' },
  ASSESSMENT_SAVE: { ar: 'حفظ واجب / اختبار', en: 'Assessment saved', tone: 'info' },
  ASSESSMENT_PUBLISH: { ar: 'نشر واجب / اختبار', en: 'Assessment published', tone: 'success' },
  ASSESSMENT_CLONED: { ar: 'نسخ واجب / اختبار', en: 'Assessment cloned', tone: 'info' },
  ASSESSMENT_SUBMISSION_REVIEWED: { ar: 'تصحيح حل طالب', en: 'Submission graded', tone: 'success' },
  ASSESSMENT_SUBMITTED: { ar: 'تسليم حل واجب', en: 'Submission received', tone: 'info' },
  STUDENT_PROFILE_VIEWED: { ar: 'عرض ملف طالب', en: 'Student profile viewed', tone: 'neutral' },
  MEDIA_INTENT_CREATED: { ar: 'بدء رفع فيديو', en: 'Video upload started', tone: 'info' },
  MEDIA_COMPLETED: { ar: 'اكتمال رفع فيديو', en: 'Video upload completed', tone: 'success' },
  MEDIA_DELETED: { ar: 'حذف فيديو', en: 'Video deleted', tone: 'danger' },
  LESSON_CREATED: { ar: 'إضافة درس جديد', en: 'Lesson created', tone: 'info' },
  LESSON_UPDATED: { ar: 'تعديل درس', en: 'Lesson updated', tone: 'info' },
  LESSON_DELETED: { ar: 'حذف درس', en: 'Lesson deleted', tone: 'danger' },
  LESSON_PREVIEW_ENABLED: { ar: 'تفعيل معاينة مجانية لدرس', en: 'Lesson preview enabled', tone: 'success' },
  LESSON_PREVIEW_DISABLED: { ar: 'إلغاء معاينة مجانية لدرس', en: 'Lesson preview disabled', tone: 'neutral' },
  COURSE_CREATED: { ar: 'إنشاء كورس جديد', en: 'Course created', tone: 'info' },
  COURSE_UPDATED: { ar: 'تعديل بيانات كورس', en: 'Course updated', tone: 'info' },
  COURSE_PUBLISHED: { ar: 'نشر كورس', en: 'Course published', tone: 'success' },
  COURSE_UNPUBLISHED: { ar: 'إلغاء نشر كورس', en: 'Course unpublished', tone: 'neutral' },
  COURSE_DELETED: { ar: 'حذف كورس', en: 'Course deleted', tone: 'danger' },
  SECTION_CREATED: { ar: 'إضافة قسم جديد', en: 'Section created', tone: 'info' },
  SECTION_UPDATED: { ar: 'تعديل قسم', en: 'Section updated', tone: 'info' },
  PLAN_CREATED: { ar: 'إضافة باقة اشتراك', en: 'Plan created', tone: 'info' },
  PLAN_UPDATED: { ar: 'تعديل سعر باقة', en: 'Plan updated', tone: 'info' },
  ADMIN_SUBSCRIPTION_GRANTED: { ar: 'منح اشتراك يدوي', en: 'Subscription granted', tone: 'success' },
  ADMIN_SUBSCRIPTION_EXTENDED: { ar: 'تمديد اشتراك يدوي', en: 'Subscription extended', tone: 'success' },
  COUPON_CREATED: { ar: 'إنشاء كوبون خصم', en: 'Coupon created', tone: 'success' },
  COUPON_UPDATED: { ar: 'تحديث كوبون خصم', en: 'Coupon updated', tone: 'info' },
  COUPON_ENABLED: { ar: 'تفعيل كوبون', en: 'Coupon enabled', tone: 'success' },
  COUPON_DISABLED: { ar: 'تعطيل كوبون', en: 'Coupon disabled', tone: 'neutral' },
  WALLET_VOUCHER_REDEEMED: { ar: 'شحن محفظة بكود فوري', en: 'Wallet voucher redeemed', tone: 'success' },
  ADMIN_ANNOUNCEMENT_SENT: { ar: 'إرسال إعلان جماعي', en: 'Bulk announcement sent', tone: 'info' },
  DEVICE_RELEASE: { ar: 'إلغاء ربط جهاز / جلسة', en: 'Device session released', tone: 'success' },
  DEVICE_RELEASE_REQUESTED: { ar: 'طلب إلغاء ربط جهاز', en: 'Device release requested', tone: 'info' },
  DEVICE_RELEASE_REFUSED: { ar: 'رفض إلغاء ربط جهاز', en: 'Device release refused', tone: 'danger' },
  COURSE_PURCHASED: { ar: 'شراء واشتراك في كورس', en: 'Course purchased', tone: 'success' },
  SUBSCRIPTION_PURCHASED: { ar: 'شراء اشتراك كورس', en: 'Subscription purchased', tone: 'success' },
  RESOURCE_UPLOADED: { ar: 'رفع ملف / مرفق للدرس', en: 'Lesson resource uploaded', tone: 'info' },
  RESOURCE_DELETED: { ar: 'حذف ملف / مرفق للدرس', en: 'Lesson resource deleted', tone: 'danger' },
  DELETION_REQUESTED: { ar: 'طلب حذف محتوى', en: 'Deletion requested', tone: 'danger' },
  DELETION_COMPLETED: { ar: 'اكتمال حذف محتوى', en: 'Deletion completed', tone: 'danger' },
};

const AUDIT_ENTITY_META: Record<string, { ar: string; en: string }> = {
  RECHARGEREQUEST: { ar: 'طلب شحن', en: 'Recharge request' },
  ASSESSMENTSUBMISSION: { ar: 'حل واجب', en: 'Submission' },
  ASSESSMENT: { ar: 'واجب / اختبار', en: 'Assessment' },
  LESSON: { ar: 'درس', en: 'Lesson' },
  COURSE: { ar: 'كورس', en: 'Course' },
  COURSESECTION: { ar: 'قسم كورس', en: 'Course section' },
  SUBSCRIPTIONPLAN: { ar: 'باقة اشتراك', en: 'Plan' },
  SUBSCRIPTION: { ar: 'اشتراك', en: 'Subscription' },
  USER: { ar: 'حساب مستخدم', en: 'User' },
  COUPON: { ar: 'كوبون خصم', en: 'Coupon' },
  NOTIFICATIONEVENT: { ar: 'إعلان جماعي', en: 'Announcement' },
  LESSONRESOURCE: { ar: 'ملف درس', en: 'Lesson resource' },
  PURCHASE: { ar: 'عملية شراء', en: 'Purchase' },
  MEDIAMAPPING: { ar: 'فيديو درس', en: 'Lesson video' },
  CATALOGDELETIONOPERATION: { ar: 'عملية حذف', en: 'Deletion operation' },
};

export const AUDIT_QUICK_FILTERS: Array<{ value: string; ar: string; en: string }> = [
  { value: '', ar: 'الكل', en: 'All' },
  { value: 'RECHARGE', ar: 'الشحن', en: 'Recharges' },
  { value: 'ASSESSMENT', ar: 'الواجبات', en: 'Assessments' },
  { value: 'LESSON', ar: 'الدروس', en: 'Lessons' },
  { value: 'MEDIA', ar: 'الفيديوهات', en: 'Videos' },
  { value: 'SUBSCRIPTION', ar: 'الاشتراكات', en: 'Subscriptions' },
  { value: 'DEVICE', ar: 'الأجهزة', en: 'Devices' },
  { value: 'COUPON', ar: 'الكوبونات', en: 'Coupons' },
  { value: 'ANNOUNCEMENT', ar: 'الإعلانات', en: 'Announcements' },
];

const ARABIC_FILTER_ALIASES: Array<[string, string]> = [
  ['شحن', 'RECHARGE'],
  ['واجب', 'ASSESSMENT'],
  ['اختبار', 'ASSESSMENT'],
  ['تصحيح', 'ASSESSMENT_SUBMISSION'],
  ['درس', 'LESSON'],
  ['دروس', 'LESSON'],
  ['كورس', 'COURSE'],
  ['فيديو', 'MEDIA'],
  ['اشتراك', 'SUBSCRIPTION'],
  ['جهاز', 'DEVICE'],
  ['أجهزة', 'DEVICE'],
  ['اجهزة', 'DEVICE'],
  ['كوبون', 'COUPON'],
  ['إعلان', 'ANNOUNCEMENT'],
  ['اعلان', 'ANNOUNCEMENT'],
  ['طالب', 'STUDENT'],
];

export function normalizeAuditQuery(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  for (const [arTerm, code] of ARABIC_FILTER_ALIASES) {
    if (trimmed.includes(arTerm)) return code;
  }
  return trimmed.toUpperCase();
}

export function formatAuditAction(action: string, ar: boolean): { label: string; tone: AuditTone } {
  const known = AUDIT_ACTION_META[action];
  if (known) return { label: ar ? known.ar : known.en, tone: known.tone };
  const readable = action
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((part, i) => (i === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(' ');
  return { label: readable || action, tone: 'neutral' };
}

export function formatAuditEntity(entityType: string, ar: boolean): string {
  const key = entityType.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const known = AUDIT_ENTITY_META[key];
  if (known) return ar ? known.ar : known.en;
  return entityType;
}

export function auditBadgeClass(tone: AuditTone): string {
  if (tone === 'success') {
    return 'border-success-fg/40 bg-success-bg text-success-fg';
  }
  if (tone === 'danger') {
    return 'border-error-fg/40 bg-error-bg text-error-fg';
  }
  if (tone === 'info') {
    return 'border-admin-border bg-admin-selected text-admin';
  }
  return 'border-border bg-field text-ink';
}
