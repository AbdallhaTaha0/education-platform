import type { Lang } from '../../i18n';

export interface HomeFaqItem {
  qAr: string;
  aAr: string;
  qEn: string;
  aEn: string;
}

export const HOME_FAQS: readonly HomeFaqItem[] = [
  {
    qAr: 'هل الدروس مسجّلة أم بث مباشر؟',
    aAr: 'جميع الدروس على FAYQ مسجّلة بجودة عالية؛ يمكنك مشاهدتها في أي وقت وإعادة أي جزء طوال فترة اشتراكك في الدورة.',
    qEn: 'Are lessons live or recorded?',
    aEn: 'All lessons on FAYQ are recorded in high quality, so you can watch anytime and revisit any explanation while your access is active.',
  },
  {
    qAr: 'هل يمكنني تجربة الشرح قبل الاشتراك؟',
    aAr: 'نعم، توفّر كل دورة معاينة مجانية للدرس الأول وفهرسًا واضحًا للدروس حتى تطمئن إلى أسلوب الشرح والمستوى قبل الاشتراك.',
    qEn: 'Can I preview a course before enrolling?',
    aEn: 'Yes. Every course includes a free first-lesson preview and a clear syllabus so you can check the teaching style and level before enrolling.',
  },
  {
    qAr: 'ما طرق الدفع المتاحة للاشتراك في الدورات؟',
    aAr: 'نوفّر طرق دفع إلكترونية ومحلية مرنة ومناسبة للطلاب وأولياء الأمور في مصر، ويمكنك الاطلاع على الطرق المتاحة وتفاصيل الاشتراك بوضوح داخل صفحة كل دورة.',
    qEn: 'What payment methods are available?',
    aEn: 'We offer flexible electronic and local payment options suited for students and parents in Egypt. Available methods and enrollment details are shown clearly on each course page.',
  },
  {
    qAr: 'هل يوجد اشتراك تلقائي أو رسوم خفية؟',
    aAr: 'لا تمامًا؛ كل دورة تعرض سعرها بوضوح بالجنيه المصري ومدة الاشتراك قبل التأكيد، ولا يوجد أي تجديد تلقائي أو خصم دون اختيارك وتأكيدك.',
    qEn: 'Is there any auto-renewal or hidden fee?',
    aEn: 'Not at all. Every course shows its exact price in EGP and access terms upfront, with zero auto-renewal or charges unless you choose and confirm enrollment yourself.',
  },
];

export function getHomeFaqs(lang: Lang): Array<readonly [string, string]> {
  return HOME_FAQS.map((item) =>
    lang === 'ar' ? ([item.qAr, item.aAr] as const) : ([item.qEn, item.aEn] as const),
  );
}
