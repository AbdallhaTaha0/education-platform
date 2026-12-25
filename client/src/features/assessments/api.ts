import { apiFetch, ApiError } from '../../auth';
export async function assessmentApi<T>(path: string, method = 'GET', body?: Record<string, unknown>): Promise<T> {
  const result = await apiFetch<{ data: T }>(path, { method, retryOnAuth: true, ...(body ? { body } : {}) });
  return result.data;
}
export function errorLabel(error: unknown, ar: boolean): string {
  const code = error instanceof ApiError ? error.code : '';
  const messages: Record<string, [string, string]> = {
    IDE_DISABLED: ['المحرر وتقييمات البرمجة متوقفة مؤقتًا في هذا الإصدار. أعمالك محفوظة.', 'The IDE and coding assessments are temporarily disabled in this version. Your work is preserved.'],
    SUBSCRIPTION_REQUIRED: ['يلزم اشتراك نشط في كورس واحد على الأقل.', 'An active course subscription is required.'],
    SUBSCRIPTION_EXPIRED: ['انتهى اشتراكك في هذا الكورس. افتح تعلّمي لتجديد الوصول قبل متابعة الاختبار.', 'Your course subscription has expired. Open My learning to renew access before continuing this quiz.'],
    PRACTICE_LIMIT_REACHED: ['انتهى رصيد التشغيل. انتظر موعد التجديد أو تواصل مع الإدارة.', 'Run allowance exhausted. Wait for reset or contact ADMIN.'],
    DRAFT_CONFLICT: ['توجد نسخة أحدث من عملك. أعد تحميل الصفحة قبل الحفظ.', 'A newer draft exists. Reload before saving.'],
    REVIEW_CONFLICT: ['تم تقييم هذا الحل بالفعل بواسطة مسؤول آخر أثناء مراجعتك.', 'This submission was already reviewed by another admin while you were working.'],
    REVIEW_CLAIMED: ['هذا الحل قيد المراجعة حاليًا بواسطة مسؤول آخر.', 'This submission is currently being reviewed by another admin.'],
    ASSESSMENT_CHANGED: ['تم تعديل التمرين. احفظ عملك ثم أعد تحميله.', 'The assessment changed. Keep your work and reload.'],
    ASSESSMENT_TIME_EXPIRED: ['انتهى الوقت المحدد لهذا الاختبار ولا يمكن تسليم إجابات جديدة.', 'The time limit for this assessment has expired and new submissions are closed.'],
    ASSESSMENTS_REQUIRED: ['اجتز التقييمات المطلوبة للمتابعة.', 'Pass the required assessments to continue.'],
    CHECKING_IN_PROGRESS: ['انتظر نتيجة الإرسال الحالي قبل المحاولة التالية.', 'Wait for the current check before trying again.'],
    CHECKING_BUSY: ['خدمة التقييم مشغولة. عملك محفوظ؛ حاول لاحقًا.', 'Checking is busy. Keep your work and retry later.'],
    TESTS_NOT_READY: ['احفظ المسودة، ثم حضّر الاختبارات وراجعها قبل النشر.', 'Save the draft, then prepare and review tests before publishing.'],
    PREPARATION_BUSY: ['قائمة تحضير الاختبارات ممتلئة. حاول لاحقًا.', 'Test preparation is busy. Try again later.'],
    NO_PROGRAM_PROBLEMS: ['لا توجد مسائل مدخلات ومخرجات في هذا التقييم.', 'This assessment has no input/output problems.'],
    VALIDATION_ERROR: ['تحقق من البيانات والتعليمات في جميع الحقول.', 'Check the values and instructions in every field.'],
    TOKEN_MISSING: ['سجل الدخول للمتابعة.', 'Sign in to continue.'],
    STORAGE_UNCONFIGURED: ['خدمة حفظ صور الحلول غير مفعلة حاليًا. تواصل مع الإدارة.', 'Solution image storage is not configured right now. Contact ADMIN.'],
    PAYLOAD_TOO_LARGE: ['حجم الملف أكبر من الحد المسموح (5 ميجابايت).', 'File exceeds the 5 MB limit.'],
    IMAGE_EXPIRED: ['انتهت صلاحية صورة الحل. ارفع الصورة مرة أخرى.', 'The solution image expired. Upload it again.'],
    RATE_LIMITED: ['تم إرسال طلبات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.', 'Too many requests. Wait a moment and try again.'],
    FORBIDDEN: ['لا يمكنك استخدام هذه الصفحة.', 'This page is not available to your account.'],
  };
  return messages[code]?.[ar ? 0 : 1] ?? (ar ? 'تعذر إكمال الطلب. احتفظ بعملك وحاول مرة أخرى.' : 'Request failed. Keep your work and retry.');
}
