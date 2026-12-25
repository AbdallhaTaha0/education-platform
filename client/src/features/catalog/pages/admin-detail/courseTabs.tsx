import { StatusBadge } from '../../../../components/ui/Badge';
import { IconEdit, IconLock } from '../../../../components/ui/Icons';
import { businessState } from '../../../../components/ui/AdminNavigation';
import type { SectionTab } from '../../../../components/ui/SectionTabs';

export const courseTabs: SectionTab[] = [
  {
    id: 'outline',
    ar: 'الأقسام والدروس',
    en: 'Sections & lessons',
    descriptionAr:
      'اختار القسم والدرس عشان ترفع الفيديو أو تعدّل الاسم. إضافة الأقسام والدروس وترتيبهم ليها أدوات لوحدها.',
    descriptionEn:
      'Choose a section and lesson to edit its video or title. Adding and ordering content has separate controls.',
  },
  {
    id: 'students',
    ar: 'طلاب الكورس وتقارير أولياء الأمور',
    en: 'Students & parent reports',
    descriptionAr:
      'تابع طلاب الكورس ده وعدد مشاهداتهم، واعمل تقرير مؤقت لولي الأمر وافتحه في واتساب بضغطة زر.',
    descriptionEn:
      'Browse this course roster and tracking view counts, then generate a temporary parent report and open a WhatsApp chat. Generation happens only when you press the button.',
  },
  {
    id: 'assessments',
    ar: 'الاختبارات والواجبات',
    en: 'Assessments',
    descriptionAr:
      'اختار القسم والدرس عشان تجهّز الاختبارات والواجبات وتراجع حلول الطلاب بسهولة.',
    descriptionEn:
      'Choose the section and lesson, then manage quizzes, assignments and submissions in a dedicated area.',
  },
  {
    id: 'materials',
    ar: 'ملفات الدروس',
    en: 'Lesson files',
    descriptionAr: 'اختار الدرس عشان ترفع ملفاته المرفقة أو تمسحها. الملفات متاحة للمشتركين بس.',
    descriptionEn:
      'Choose a lesson to upload or remove files. Files are available only to entitled students.',
  },
  {
    id: 'details',
    ar: 'تعديل بيانات الكورس',
    en: 'Edit course details',
    descriptionAr: 'عدّل اسم الكورس ووصفه والصف والمادة والمدرس بالعربي والإنجليزي، وبعدين احفظ.',
    descriptionEn:
      'Edit bilingual titles, descriptions and academic classification, then save the course details.',
  },
  {
    id: 'access',
    ar: 'الأسعار ومدة الاشتراك',
    en: 'Prices & subscription access',
    descriptionAr: 'أضف أو عدّل عروض السعر ومدة الاشتراك. كل عرض ليه زر حفظ لوحده.',
    descriptionEn:
      'Add or edit price offers and access duration/deadline. Save each offer using its own form.',
  },
  {
    id: 'publish',
    ar: 'النشر والأرشفة والحذف',
    en: 'Publish, archive & delete',
    descriptionAr:
      'راجع قائمة جاهزية النشر. الأرشفة تقدر ترجع فيها في أي وقت، أما الحذف النهائي بيمسح الكورس نهائيًا بعد التأكيد.',
    descriptionEn:
      'Review publication readiness. Archiving can be reversed; permanent deletion removes content through the required confirmation.',
  },
];

export function DetailStatusBadge({ status, ar }: { status: string; ar: boolean }): JSX.Element {
  const text = businessState(status, ar);
  if (status === 'PUBLISHED') return <StatusBadge tone="success" text={text} />;
  if (status === 'PROCESSING') return <StatusBadge tone="pending" text={text} />;
  if (status === 'READY') return <StatusBadge tone="info" text={text} />;
  if (status === 'FAILED' || status === 'DELETION_FAILED') {
    return <StatusBadge tone="error" text={text} />;
  }
  if (status === 'ARCHIVED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-3 py-1 text-xs font-bold text-muted sm:text-sm">
        <IconLock size={14} />
        <span>{text}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-admin-border bg-admin-selected px-3 py-1 text-xs font-bold text-admin sm:text-sm">
      <IconEdit size={14} />
      <span>{text}</span>
    </span>
  );
}

export function materialsBlockedReason(
  course: { workingCopyId?: string | null; status: string; deletionRequestedAt: string | null },
  ar: boolean,
): string | undefined {
  if (course.workingCopyId) {
    return ar
      ? 'افتح مسودة التعديل عشان تدير الملفات؛ النسخة المنشورة بتفضل محفوظة.'
      : 'Open the working draft to manage files; the published version is retained.';
  }
  if (course.status === 'ARCHIVED' || course.deletionRequestedAt) {
    return ar
      ? 'تعديل الملفات موقوف والكورس مؤرشف أو بيتحذف.'
      : 'File changes are unavailable while archived or deleting.';
  }
  return undefined;
}
