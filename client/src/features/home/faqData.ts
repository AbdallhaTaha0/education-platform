import type { Lang } from '../../i18n';

export interface HomeFaqItem {
  qAr: string;
  aAr: string;
  qEn: string;
  aEn: string;
}

export const HOME_FAQS: readonly HomeFaqItem[] = [
  {
    qAr: 'هل الدروس مناسبة للمبتدئين؟',
    aAr: 'راجع وصف الدورة قبل الاشتراك؛ فالمستوى والمحتوى يختلفان من دورة إلى أخرى حسب الصف الدراسي والفصل.',
    qEn: 'Are the lessons suitable for beginners?',
    aEn: 'Read the course description before enrolling; the level and content vary by grade and term.',
  },
  {
    qAr: 'هل الدروس مباشرة أم مسجّلة؟',
    aAr: 'جميع الدروس مسجّلة — لا توجد حصص مباشرة — ويمكنك الرجوع إلى الشرح في أي وقت طوال فترة اشتراكك في الدورة.',
    qEn: 'Are lessons live or recorded?',
    aEn: 'All lessons are recorded — there are no live classes — so you can revisit explanations anytime while your access is active.',
  },
  {
    qAr: 'ما مدة الاشتراك في الدورة؟',
    aAr: 'توضّح كل دورة مدتها قبل الاشتراك: إمّا عدد أيام محدد يبدأ من وقت الشراء، أو موعد ثابت لنهاية الفصل أو العام الدراسي، أو وصول مفتوح دون تاريخ انتهاء حتى الحذف النهائي للدورة. أما الباقات فلها موعد انتهاء واحد مشترك موضّح في صفحتها.',
    qEn: 'How long can I access a course?',
    aEn: 'Each offer states its exact access terms: a duration from purchase, a fixed term or year deadline, or open access until permanent course removal. Packages state one shared deadline.',
  },
  {
    qAr: 'كيف أشترك في دورة مجانية أو مدفوعة؟',
    aAr: 'الدورة المجانية لا تحتاج إلى رصيد؛ انتقل إلى صفحتها وأكّد الاشتراك مباشرة. أما الدورة المدفوعة، فإذا لم يكن رصيدك كافيًا اشحن المحفظة أولًا وانتظر مراجعة الإدارة للتحويل، وبعد إضافة الرصيد أكّد اشتراكك في الدورة بنفسك.',
    qEn: 'How do I enroll in a free or paid course?',
    aEn: 'A free course needs no wallet funds; confirm enrollment from its offer. For a paid course, add funds if needed, wait for admin review, then confirm the course purchase yourself.',
  },
];

export function getHomeFaqs(lang: Lang): Array<readonly [string, string]> {
  return HOME_FAQS.map((item) =>
    lang === 'ar' ? ([item.qAr, item.aAr] as const) : ([item.qEn, item.aEn] as const),
  );
}
