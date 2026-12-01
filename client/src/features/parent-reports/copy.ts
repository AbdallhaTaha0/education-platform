/** Bilingual copy for the ADMIN Students & Parent Reports workspace.
 *
 * Arabic is primary (RTL) and English secondary (LTR). Keeping the strings in
 * the feature folder avoids touching the shared locale bundles, which are not
 * part of this worker's ownership.
 */

export interface Bilingual {
  ar: string;
  en: string;
}

function pick(value: Bilingual, lang: 'ar' | 'en'): string {
  return lang === 'ar' ? value.ar : value.en;
}

export function t(value: Bilingual, lang: 'ar' | 'en'): string {
  return pick(value, lang);
}

export const copy = {
  panelTitle: {
    ar: 'طلاب الكورس وتقارير أولياء الأمور',
    en: 'Course students & parent reports',
  },
  panelIntro: {
    ar: 'اختار الطالب من قائمة الكورس أو ابحث عنه، وحدّد فترة التقرير. التقرير بيتجهّز لما تضغط على الزر، وإنت اللي بتبعت الرسالة بنفسك على واتساب.',
    en: 'Browse the course students or search for a student, then choose the report period. Generate the report with the button and send the message manually in WhatsApp.',
  },
  search: {
    ar: 'ابحث باسم الطالب في الكورس ده',
    en: 'Search this course roster by name',
  },
  searchHint: {
    ar: 'البحث في طلاب الكورس ده بس.',
    en: 'Search applies to this course roster only.',
  },
  loading: { ar: 'جاري التحميل…', en: 'Loading…' },
  retry: { ar: 'إعادة المحاولة', en: 'Retry' },
  rosterFailed: {
    ar: 'ما قدرناش نحمّل قائمة طلاب الكورس دلوقتي.',
    en: 'The course roster could not be loaded. No student data was loaded.',
  },
  emptyRoster: {
    ar: 'مفيش طلاب مشتركين في الكورس ده لحد دلوقتي. إنشاء الحساب لوحده مش بيدي اشتراك.',
    en: 'No students are enrolled in this course. Registration alone does not grant course access.',
  },
  emptySearch: {
    ar: 'مفيش طلاب مطابقين للبحث ده. جرّب اسم تاني.',
    en: 'No results for this search. Try another name.',
  },
  adminOnly: {
    ar: 'تفاصيل عدد المشاهدات دي للإدارة بس، ومش بتظهر في نص التقرير لولي الأمر.',
    en: 'Detailed view counts are ADMIN-only and never appear in the parent text.',
  },
  guardianAvailable: { ar: 'رقم ولي الأمر متسجّل', en: 'Guardian number registered' },
  guardianMissing: {
    ar: 'مفيش رقم ولي أمر متسجّل. تقدر تعرض التقرير، بس مش هتقدر تفتح محادثة واتساب.',
    en: 'No guardian number is registered. The report can be viewed, but no WhatsApp chat can be opened.',
  },
  noActivity: { ar: 'مفيش نشاط مسجّل', en: 'No recorded activity' },
  viewsLabel: { ar: 'مشاهدات مسجّلة', en: 'Recorded views' },
  unknownCount: { ar: 'غير معروف', en: 'Unknown' },
  lastViewed: { ar: 'آخر مشاهدة', en: 'Last viewed' },
  selectStudent: { ar: 'اختار طالب', en: 'Select a student' },
  selectedStudent: { ar: 'الطالب المحدد', en: 'Selected student' },
  perVideoTitle: {
    ar: 'عدد المشاهدات لكل فيديو (للإدارة بس)',
    en: 'Per-video view counts (ADMIN only)',
  },
  perVideoIntro: {
    ar: 'العدد ده يخص نسخة الفيديو الحالية الموضّحة تحت، ومش معناه إن النسخة القديمة ما اتشافتش.',
    en: 'Counts belong to the current media version shown below. An earlier media version is not assumed to be unseen.',
  },
  coverageKnown: { ar: 'التغطية معروفة', en: 'Coverage known' },
  coveragePartial: {
    ar: 'التغطية جزئية؛ ممكن ما تكونش كل المشاهدات اتسجّلت.',
    en: 'Partial coverage; not every view may be recorded.',
  },
  coverageUnavailable: {
    ar: 'تتبع المشاهدات مش متاح للفيديو ده.',
    en: 'Tracking unavailable for this video.',
  },
  viewsFailed: {
    ar: 'ما قدرناش نحمّل تفاصيل مشاهدات الطالب ده.',
    en: 'View counts could not be loaded for this student.',
  },
  trackingStarted: {
    ar: 'بدأ تسجيل المشاهدات في',
    en: 'View tracking started on',
  },
  trackingNotStarted: {
    ar: 'لسه ما بدأش تسجيل المشاهدات. النشاط القديم غير مسجّل ومش معناه صفر مشاهدات.',
    en: 'View tracking has not started. Earlier activity is not recorded and is not zero.',
  },
  reportTitle: { ar: 'تقرير ولي الأمر', en: 'Parent report' },
  reportIntro: {
    ar: 'التقرير بيتجهّز وقت ما تضغط بس. النص مؤقت وبيتمسح فور فتحه في واتساب؛ مفيش أرشيف أو سجل إرسال، والمنصة ما تقدرش تعرف إذا كانت الرسالة اتبعتت فعلاً ولا لأ.',
    en: 'The report is generated only on click. The text is temporary and is discarded as soon as it is handed to WhatsApp. There is no archive and no sent log, and the platform cannot know whether the message was sent.',
  },
  scopeCourseOnly: { ar: 'الكورس ده بس', en: 'This course only' },
  scopeCombined: { ar: 'كورسات مختارة', en: 'Selected courses' },
  scopeHint: {
    ar: 'التقرير بيشمل الاشتراكات السارية دلوقتي بس. الكورس المؤرشف بيظهر لو لسه متاح في الاشتراك.',
    en: 'The report covers current memberships only. An archived course is offered for selection while it remains available.',
  },
  reportTypeWeek: { ar: 'أسبوع', en: 'Week' },
  reportTypeTwoWeeks: { ar: 'أسبوعين', en: 'Two weeks' },
  reportTypeFourWeeks: { ar: '٤ أسابيع', en: 'Four weeks' },
  reportTypeWeekHint: {
    ar: 'آخر ٧ أيام لحد دلوقتي، في جزء أسبوعي واحد.',
    en: 'Seven days ending now, split into one weekly section.',
  },
  reportTypeTwoWeeksHint: {
    ar: 'آخر ١٤ يوم لحد دلوقتي، متقسّمين لأسبوع أول وأسبوع تاني.',
    en: 'Fourteen days ending now, split into Week 1 and Week 2.',
  },
  reportTypeFourWeeksHint: {
    ar: 'آخر ٢٨ يوم لحد دلوقتي، متقسّمين على ٤ أسابيع.',
    en: 'Twenty-eight days ending now, split into four weekly sections.',
  },
  generate: { ar: 'تجهيز التقرير', en: 'Generate report' },
  generateAndSend: { ar: 'تجهيز وفتح في واتساب', en: 'Generate & open WhatsApp' },
  noStudentReason: {
    ar: 'اختار طالب من القائمة الأول.',
    en: 'Select a student from the roster first.',
  },
  noCourseReason: {
    ar: 'اختار كورس واحد على الأقل.',
    en: 'Select at least one course.',
  },
  busyReason: {
    ar: 'استنّى لحد ما الطلب الحالي يخلص.',
    en: 'Wait for the current request to finish.',
  },
  period: { ar: 'الفترة', en: 'Period' },
  periodNote: {
    ar: 'الفترة بتبدأ من تاريخ البداية لحد قبل تاريخ النهاية بتوقيت القاهرة.',
    en: 'Start is inclusive and end is exclusive, Africa/Cairo.',
  },
  generatedAt: { ar: 'وقت التجهيز', en: 'Generated at' },
  preparedFor: { ar: 'المستلم الحالي', en: 'Current recipient' },
  partLabel: { ar: 'الجزء', en: 'Part' },
  openPart: { ar: 'فتح الجزء ده في واتساب', en: 'Open this part in WhatsApp' },
  copyPart: { ar: 'نسخ النص', en: 'Copy text' },
  copied: { ar: 'تم نسخ النص. الصقه في محادثة واتساب وابعته بنفسك؛ المنصة مش بتبعت الرسالة ومش بتأكد وصولها.', en: 'Text copied. Paste it into the WhatsApp chat yourself; the platform does not send and does not confirm delivery.' },
  copyFailed: { ar: 'ما قدرناش ننسخ النص تلقائيًا. حدّده وانسخه يدويًا.', en: 'Copy failed. Select the text and copy it manually.' },
  remaining: { ar: 'أجزاء لسه ما اتفتحتش في واتساب', en: 'Parts not yet handed over' },
  allPartsHanded: {
    ar: 'كل الأجزاء اتنقلت لواتساب. نسخة المنصة اتمسحت، وتقدر تجهّز التقرير تاني في أي وقت.',
    en: 'All parts were handed over. The platform copy is discarded; ADMIN can regenerate at any time.',
  },
  disposed: {
    ar: 'نسخة التقرير اتمسحت من المنصة وما ينفعش ترجعها. جهّز تقرير جديد وقت ما تحتاج.',
    en: 'The platform copy of the report was discarded. It cannot be recovered; generate a new report when needed.',
  },
  whatsappOpened: {
    ar: 'تم فتح طلب واتساب. الإرسال بيتم يدويًا جوه المحادثة، والصفحة هنا ما تقدرش تتأكد إن الرسالة اتبعتت.',
    en: 'WhatsApp open was requested. Sending stays manual inside the chat; this page cannot know whether the chat opened or the message was sent.',
  },
  popupBlocked: {
    ar: 'المتصفح منع فتح النافذة. استخدم زر الفتح اليدوي أو النسخ تحت، وما فيش تأكيد إرسال هنا.',
    en: 'The browser blocked the new window. Use the manual open or copy control below. Nothing is confirmed as sent.',
  },
  fallbackOpen: { ar: 'فتح المحادثة يدويًا', en: 'Open chat manually' },
  partTooLong: {
    ar: 'الجزء ده أطول من الحد المسموح لرابط واتساب. انسخه والصقه في المحادثة بنفسك؛ النص كامل وما اتقصش منه حاجة.',
    en: 'This part exceeds the WhatsApp URL limit. Copy it and paste it into the chat; nothing was truncated.',
  },
  contactChanged: {
    ar: 'رقم ولي الأمر اتغيّر بعد تجهيز التقرير، عشان كده النص اتمسح وما اتفتحتش أي محادثة. راجع الرقم وجهّز التقرير من تاني.',
    en: 'The guardian number changed after the text was prepared. The text was discarded and no chat was opened. Generate the report again after reviewing the guardian number.',
  },
  contactMissing: {
    ar: 'مفيش رقم ولي أمر متسجّل دلوقتي. تقدر تشوف التقرير وتنسخه، بس مش هتقدر تفتح محادثة واتساب.',
    en: 'No guardian number is currently registered. The report can be viewed and copied, but no WhatsApp chat can be opened.',
  },
  contactUnverified: {
    ar: 'ما قدرناش نتأكد من رقم ولي الأمر دلوقتي، فعشان كده ما فتحناش المحادثة. جرّب تاني.',
    en: 'The guardian number could not be rechecked now, so no chat was opened. Please retry.',
  },
  generateFailed: {
    ar: 'ما قدرناش نجهّز التقرير، ومفيش أي نص محفوظ.',
    en: 'The report could not be generated. No text is held.',
  },
  coursesFailed: {
    ar: 'ما قدرناش نحمّل كورسات الطالب ده.',
    en: "This student's reportable courses could not be loaded.",
  },
  reportCoursesLabel: { ar: 'كورسات التقرير المتاحة', en: 'Available report courses' },
  disposeNow: { ar: 'مسح النص دلوقتي', en: 'Discard text now' },
  cancel: { ar: 'إلغاء', en: 'Cancel' },
  adminRoleOnly: { ar: 'الصفحة دي متاحة لحسابات الإدارة فقط.', en: 'This page is ADMIN only.' },
  rosterPageLabel: { ar: 'صفحة القائمة', en: 'Roster page' },
  previous: { ar: 'السابق', en: 'Previous' },
  next: { ar: 'التالي', en: 'Next' },
  firstPage: { ar: 'دي أول صفحة.', en: 'You are on the first page.' },
  lastPage: { ar: 'دي آخر صفحة.', en: 'You are on the last page.' },
  viewsPageLabel: { ar: 'صفحة الدروس', en: 'Lesson page' },
  coursesPageLabel: { ar: 'صفحة الكورسات', en: 'Course page' },
  paginationNote: {
    ar: 'استخدم «السابق» و«التالي» عشان تتنقل في باقي القائمة.',
    en: 'Use Previous and Next to browse the rest of the list.',
  },
  viewedStatusNote: {
    ar: 'كلمة «شاهد» معناها إن الطالب شغّل ٣٠ ثانية على الأقل من الفيديو، ومش معناها إنه خلّص الفيديو بالكامل.',
    en: '"Viewed" means at least 30 seconds of playback; it does not mean the video was completed.',
  },
  whatsappDraftNote: {
    ar: 'المنصة بتمسح نسختها بس، ومش بتقدر تمسح المسودة أو الرسالة من جهازك أو من موبايل ولي الأمر.',
    en: 'The platform deletes only its own copy; it cannot erase the draft or message from your device or the guardian phone.',
  },
} as const;

export type CopyKey = keyof typeof copy;

export function bilingual(key: CopyKey): Bilingual {
  return copy[key] as Bilingual;
}

export function tr(key: CopyKey, lang: 'ar' | 'en'): string {
  return pick(bilingual(key), lang);
}

export type ReportTypeCopy = {
  label: Bilingual;
  hint: Bilingual;
};

export const reportTypeCopy = {
  WEEK: { label: copy.reportTypeWeek, hint: copy.reportTypeWeekHint },
  TWO_WEEKS: { label: copy.reportTypeTwoWeeks, hint: copy.reportTypeTwoWeeksHint },
  FOUR_WEEKS: { label: copy.reportTypeFourWeeks, hint: copy.reportTypeFourWeeksHint },
} as const;
