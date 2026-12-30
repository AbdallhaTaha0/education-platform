import aliTahaBanner640 from '../../assets/fayq-ali-taha-640.webp';
import aliTahaBanner1280 from '../../assets/fayq-ali-taha-1280.webp';
import saifBanner640 from '../../assets/fayq-saif-640.webp';
import saifBanner1280 from '../../assets/fayq-saif-1280.webp';

export type AudienceKey = 'student' | 'parent';

export type CopyFn = (arText: string, enText: string) => string;

export interface AudienceCard {
  key: string;
  icon: JSX.Element;
  title: string;
  body: string;
}

export interface FounderStory {
  key: string;
  image: string;
  srcSet: string;
  alt: string;
  tag: string;
  title: string;
  description: string;
}

export const BTN_CYAN =
  'inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-transparent bg-primary font-extrabold text-primary-ink no-underline shadow-[var(--elev-btn-primary)] transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-primary-hover hover:shadow-[var(--elev-btn-primary-hover)] active:translate-y-0 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2';

export const BTN_HERO_CYAN =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-transparent bg-[var(--hl-cta-bg)] font-extrabold text-[var(--hl-cta-ink)] no-underline shadow-[var(--elev-btn-primary)] transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-[var(--hl-cta-bg-hover)] hover:shadow-[var(--elev-btn-primary-hover)] active:translate-y-0 active:scale-[0.98]';

export const BTN_HERO_OUTLINE =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-[var(--hl-outline-border)] bg-[var(--hl-outline-bg)] font-extrabold text-[var(--hl-outline-ink)] no-underline shadow-[var(--elev-btn-ghost)] transition-[transform,background-color,border-color,color] duration-200 hover:-translate-y-0.5 hover:border-[var(--hl-outline-hover-border)] hover:bg-[var(--hl-outline-bg-hover)] hover:text-[var(--hl-outline-hover-ink)] active:translate-y-0 active:scale-[0.98]';

export const BTN_DARK =
  'inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-border-strong bg-elevated px-[22px] text-[15px] font-extrabold text-ink no-underline shadow-rest transition-[transform,background-color,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-primary-strong hover:bg-interactive hover:shadow-lift active:translate-y-0 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2';

export function getAudienceData(c: CopyFn): Record<AudienceKey, AudienceCard[]> {
  return {
    student: [
      {
        key: 'schedule',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <polygon points="6 4 20 12 6 20 6 4" />
          </svg>
        ),
        title: c('ذاكر في وقتك ومن أي جهاز', 'Study anytime, on any device'),
        body: c(
          'دروس مسجّلة بجودة عالية، تتحكّم في سرعة الفيديو وتكمل من آخر ثانية وقفت عندها سواء من الموبايل أو اللاب توب.',
          'High-quality recorded lessons with speed control and automatic resume from your phone or laptop.',
        ),
      },
      {
        key: 'kit',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
          </svg>
        ),
        title: c('ملفاتك وكويزاتك تحت كل فيديو', 'Notes & quizzes under every video'),
        body: c(
          'بعد كل درس بتلاقي ملف شرح الدرس للتحميل، ملف الواجب، وكويز على الدرس تتأكد بيه إنك فهمت الدرس صح.',
          'Under every lesson you get the lesson notes PDF, homework sheet, and a quiz to verify understanding.',
        ),
      },
      {
        key: 'preview',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
        ),
        title: c('جرّب بنفسك قبل ما تشترك', 'Preview before you enroll'),
        body: c(
          'معاينة مجانية للدرس الأول وفهرس واضح لكل كورس عشان تطمّن لأسلوب الشرح قبل ما تاخد قرار الاشتراك.',
          'A free first-lesson preview and clear course syllabus so you can test the teaching style before enrolling.',
        ),
      },
    ],
    parent: [
      {
        key: 'pricing',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <line x1="2" y1="10" x2="22" y2="10" />
          </svg>
        ),
        title: c('سعر واضح 100% بالجنيه المصري', 'Clear EGP pricing upfront'),
        body: c(
          'كل كورس مكتوب عليه سعره بالجنيه المصري وتفاصيل الوصول بوضوح كامل بدون أي مصاريف خفية أو تجديد تلقائي.',
          'Every course lists its exact price in EGP and access terms upfront with zero hidden fees or auto-renewal.',
        ),
      },
      {
        key: 'tracking',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
        ),
        title: c('متابعة واضحة لتقدّم ابنك', 'Clear progress visibility'),
        body: c(
          'تقدر تطمّن على الدروس اللي خلّصها، نتائج الكويزات، وحالة اشتراكاته كلها من مكان واحد بوضوح.',
          'Keep track of completed lessons, quiz outcomes, and active subscriptions clearly from one place.',
        ),
      },
      {
        key: 'control',
        icon: (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
        ),
        title: c('تحكّم كامل بدون خصم مفاجئ', 'Full control, no surprise charges'),
        body: c(
          'مفيش أي اشتراك تلقائي أو تجديد إجباري؛ تختار الكورس اللي محتاجه وتأكّد الاشتراك بنفسك وقت ما تقرر.',
          'No automatic subscriptions or forced renewals; you pick the course you need and confirm enrollment yourself.',
        ),
      },
    ],
  };
}

export function getEnrollmentSteps(c: CopyFn): ReadonlyArray<readonly [string, string]> {
  return [
    [
      c('اختار الكورس', 'Choose your course'),
      c(
        'راجع المنهج والسعر بالجنيه المصري وشوف المعاينة المجانية للدرس الأول.',
        'Review the syllabus and EGP price, and watch the free first-lesson preview.',
      ),
    ],
    [
      c('أنشئ حسابك وأكّد الاشتراك', 'Create your account & confirm'),
      c(
        'سجّل حسابك في دقيقة، واختار طريقة الدفع المتاحة والمناسبة ليك من صفحة الاشتراك بكل سهولة.',
        'Create your account in a minute and pick the available payment option that suits you on the checkout page.',
      ),
    ],
    [
      c('ابدأ المذاكرة فورًا', 'Start learning right away'),
      c(
        'كل دروسك المسجّلة، ملفات الشرح، الواجبات، والكويزات هتفتح معاك فورًا في «دوراتي» من أي جهاز.',
        'Your recorded lessons, notes PDFs, homework, and quizzes open immediately in My Learning from any device.',
      ),
    ],
  ];
}

// Ali & Taha appear first, ahead of Saif (per owner direction).
export function getFounderStories(c: CopyFn): FounderStory[] {
  return [
    {
      key: 'ali-taha',
      image: aliTahaBanner1280,
      srcSet: `${aliTahaBanner640} 640w, ${aliTahaBanner1280} 1280w`,
      alt: c(
        'علي وطه يتعاونان في البرمجة والتعلّم ضمن مشهد لمنصة FAYQ.',
        'Ali and Taha collaborating on programming and learning in a FAYQ scene.',
      ),
      tag: 'ALI · TAHA · TECH & EDUCATION',
      title: c('المؤسسان وقائدا التطوير التقني والمحتوى التعليمي', 'Founders & Technology and Education Leads'),
      description: c(
        'يبنيان منصة FAYQ وتجربتها التعليمية، ويجمعان بين الهندسة البرمجية وتبسيط البرمجة لطلاب ثانوي.',
        'Ali and Taha build the FAYQ platform and its learning experience together, combining software engineering with step-by-step programming courses for high school students.',
      ),
    },
    {
      key: 'saif',
      image: saifBanner1280,
      srcSet: `${saifBanner640} 640w, ${saifBanner1280} 1280w`,
      alt: c('سيف في مشهد إبداعي لإعداد محتوى FAYQ.', 'Saif in a creative FAYQ content production scene.'),
      tag: 'SAIF · FOUNDER & MARKETING',
      title: c('المؤسس وقائد التسويق والهوية الإبداعية', 'Founder & Marketing Lead'),
      description: c(
        'صاحب الفكرة التي انطلقت منها FAYQ، ويقود الهوية الإبداعية وصناعة المحتوى والإنتاج المرئي.',
        'Originator of the FAYQ vision, leading marketing strategy, creative identity, content production, and visual direction.',
      ),
    },
  ];
}
