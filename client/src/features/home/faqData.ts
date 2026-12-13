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
    aAr: 'راجع وصف الكورس قبل ما تشترك؛ لأن المستوى والمحتوى بيختلفوا من كورس للتاني حسب الصف الدراسي والترم.',
    qEn: 'Are the lessons suitable for beginners?',
    aEn: 'Read the course description before enrolling; the level and content vary by grade and term.',
  },
  {
    qAr: 'الدروس مباشرة ولا مسجّلة؟',
    aAr: 'كل الدروس مسجّلة — مفيش حصص مباشرة — وتقدر ترجع للشرح في أي وقت طول فترة اشتراكك في الكورس.',
    qEn: 'Are lessons live or recorded?',
    aEn: 'All lessons are recorded — there are no live classes — so you can revisit explanations anytime while your access is active.',
  },
  {
    qAr: 'مدة الاشتراك في الكورس قد إيه؟',
    aAr: 'كل كورس بيوضّح مدته قبل الاشتراك: يا إما عدد أيام محدد بيبدأ من وقت الشراء، أو موعد ثابت لنهاية الترم أو السنة، أو اشتراك مفتوح من غير انتهاء لحد ما الإدارة تحذف الكورس نهائيًا. أما الباقات فبيكون ليها موعد انتهاء واحد مشترك ومكتوب في صفحتها.',
    qEn: 'How long can I access a course?',
    aEn: 'Each offer states its exact access terms: a duration from purchase, a fixed term or year deadline, or open access until permanent course removal. Packages state one shared deadline.',
  },
  {
    qAr: 'إزاي أشترك في كورس مجاني أو مدفوع؟',
    aAr: 'الكورس المجاني مش بيحتاج رصيد؛ ادخل على صفحته وأكّد الاشتراك على طول. أما الكورس المدفوع، فلو رصيدك مش مكفّي اشحن المحفظة الأول واستنّى مراجعة الإدارة للتحويل، وبعد ما الرصيد ينزل ادخل أكّد اشتراكك في الكورس بنفسك.',
    qEn: 'How do I enroll in a free or paid course?',
    aEn: 'A free course needs no wallet funds; confirm enrollment from its offer. For a paid course, add funds if needed, wait for admin review, then confirm the course purchase yourself.',
  },
];

export function getHomeFaqs(lang: Lang): Array<readonly [string, string]> {
  return HOME_FAQS.map((item) =>
    lang === 'ar' ? ([item.qAr, item.aAr] as const) : ([item.qEn, item.aEn] as const),
  );
}
