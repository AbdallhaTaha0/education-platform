import { useState } from 'react';
import { publicHref } from '../../../seo/paths';
import { Container } from '../../../components/ui/Card';
import {
  IconArrowEnd,
  IconCheck,
  IconChevronDown,
  IconPlay,
  IconShield,
} from '../../../components/ui/Icons';
import { PublicCatalogSections } from '../../catalog/pages/PublicCatalogPage';
import { useLang, type Lang } from '../../../i18n';
import { useAuth } from '../../../auth';
import { gradeLabel } from '../../academic/model';
import { homeHeroImage, homeHeroImageSrcSet, homeHeroImageSizes } from '../../../seo/metadata';
import aliTahaBanner640 from '../../../assets/fayq-ali-taha-640.webp';
import aliTahaBanner1280 from '../../../assets/fayq-ali-taha-1280.webp';
import saifBanner640 from '../../../assets/fayq-saif-640.webp';
import saifBanner1280 from '../../../assets/fayq-saif-1280.webp';

type TextPair = readonly [string, string];

interface FounderStory {
  key: string;
  image: string;
  srcSet: string;
  alt: string;
  founders: {
    name: string;
    title: string;
    description: string;
  }[];
}

function HeroSection({
  lang,
  slogan,
  userRole,
  grade,
  onSelectGrade,
  onJumpToHow,
}: {
  lang: Lang;
  slogan: string;
  userRole: 'STUDENT' | 'ADMIN' | null;
  grade: string;
  onSelectGrade: (value: string) => void;
  onJumpToHow: () => void;
}): JSX.Element {
  const c = (ar: string, en: string): string => (lang === 'ar' ? ar : en);
  const workspaceHref = userRole === 'ADMIN' ? '#/admin/summary' : '#/dashboard';

  return (
    <section className="select-none py-4 md:py-10 lg:py-12" aria-labelledby="hero-title">
      <Container>
        <div className="grid items-center gap-8 lg:grid-cols-[1.15fr_0.95fr] lg:gap-12">
          <div className="min-w-0 text-start">
            <h1
              id="hero-title"
              className="text-[clamp(30px,3.3vw,48px)] font-extrabold leading-[1.2] text-ink rtl:leading-[1.3]"
            >
              {c('افهم البرمجة صح.', 'Understand programming.')}
              <br />
              <span className="text-primary-strong">
                {c('وكمّل مذاكرتك بثقة.', 'Study with confidence.')}
              </span>
            </h1>
            <p className="mt-4 max-w-[50ch] text-base leading-relaxed text-muted md:text-[17px]">
              {c(
                'كورسات Programming & AI مسجّلة لأولى وتانية ثانوي (عربي ولغات). افهم الفكرة واكتب الكود بإيدك، وحل اختبارات وواجبات بتصحيح فعلي في الوقت اللي يناسبك.',
                'Recorded Programming & AI courses for first and second secondary students (Arabic & Languages). Understand every concept, practice with real quizzes and graded homework, and learn on your schedule.',
              )}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
              <a
                className="inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-transparent bg-primary px-6 py-2.5 text-base font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                href={publicHref('#/courses', lang)}
              >
                <span>{c('تصفّح الكورسات', 'Browse courses')}</span>
                <IconArrowEnd size={18} />
              </a>
              {userRole ? (
                <a
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-border-strong bg-elevated px-5 py-2 text-sm font-bold text-ink no-underline transition-colors hover:border-primary-strong hover:bg-interactive"
                  href={workspaceHref}
                >
                  {userRole === 'ADMIN'
                    ? c('لوحة الإدارة', 'My workspace')
                    : c('كورساتي', 'My workspace')}
                </a>
              ) : (
                <a
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-border-strong bg-elevated px-5 py-2 text-sm font-bold text-ink no-underline transition-colors hover:border-primary-strong hover:bg-interactive"
                  href="#/register"
                >
                  {c('ابدأ الآن مجانًا', 'Start free now')}
                </a>
              )}
            </div>
            <p className="mt-3 text-xs font-bold text-muted sm:text-sm">
              {c(
                'كورس تجريبي مجاني · معاينة لأول درس · بدون فيزا',
                'Free starter course · Free first-lesson preview · No credit card needed',
              )}
            </p>
            <p className="mt-4 text-sm font-semibold text-muted" data-testid="brand-slogan">
              {slogan}
            </p>

            <aside
              className="mt-6 rounded-2xl border border-border bg-surface p-4 sm:p-5"
              aria-labelledby="grade-choice-title"
            >
              <h2 id="grade-choice-title" className="text-base font-extrabold text-ink sm:text-lg">
                {c('اختر صفّك الدراسي', 'Which grade are you in?')}
              </h2>
              <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(['FIRST_SECONDARY', 'SECOND_SECONDARY'] as const).map((value, index) => {
                  const active = grade === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectGrade(value)}
                      className={`group flex min-h-[56px] w-full items-center gap-3 rounded-xl border p-3.5 text-start transition-colors ${
                        active
                          ? 'border-primary-strong bg-selected'
                          : 'border-border-strong bg-field hover:border-primary-strong hover:bg-interactive'
                      }`}
                    >
                      <span
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary text-lg font-extrabold tabular-nums text-primary-ink"
                        aria-hidden="true"
                      >
                        {lang === 'ar' ? ['١', '٢'][index] : index + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block text-sm font-extrabold text-ink sm:text-base">
                          {gradeLabel(value, lang)}
                        </strong>
                      </span>
                      <IconArrowEnd
                        size={18}
                        className="ms-auto text-muted transition-colors group-hover:text-primary-strong"
                      />
                    </button>
                  );
                })}
              </div>
            </aside>
          </div>

          <div className="min-w-0">
            <figure className="overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-lift">
              <img
                src={homeHeroImage}
                srcSet={homeHeroImageSrcSet}
                sizes={homeHeroImageSizes}
                alt={c(
                  'علي وطه وسيف بيشتغلوا سوا على لابتوب في مشهد تعليمي وتقني لـ FAYQ.',
                  'Ali, Taha and Saif collaborating around a laptop in a FAYQ learning and technology scene.',
                )}
                className="block h-auto w-full bg-player object-cover"
                width={1280}
                height={512}
                decoding="async"
              />
              <figcaption className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-elevated px-4 py-3 text-start">
                <span className="inline-flex items-center gap-2 text-xs font-extrabold text-primary-strong sm:text-sm">
                  <span className="inline-block h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
                  {c('ابدأ صح · شرح Programming & AI للغات والعربي', 'Start right · Programming & AI for Arabic & Languages')}
                </span>
                <button
                  type="button"
                  onClick={onJumpToHow}
                  className="inline-flex min-h-[44px] items-center text-sm font-bold text-ink underline underline-offset-4 transition-colors hover:text-primary-strong"
                >
                  {c('إزاي تشترك؟', 'How does enrollment work?')}
                </button>
              </figcaption>
            </figure>
          </div>
        </div>
      </Container>
    </section>
  );
}

function BenefitsSection({ lang, benefits }: { lang: Lang; benefits: readonly TextPair[] }): JSX.Element {
  const icons = [IconPlay, IconCheck, IconShield] as const;

  return (
    <section
      className="border-y border-border bg-surface py-8"
      aria-label={lang === 'ar' ? 'التعلّم على FAYQ' : 'Learning on FAYQ'}
    >
      <Container>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3 md:gap-0">
          {benefits.map(([title, body], index) => {
            const Icon = icons[index] ?? IconCheck;
            return (
              <div
                key={title}
                className={`flex items-start gap-3.5 text-start ${
                  index > 0
                    ? 'border-t border-border pt-5 md:border-s md:border-t-0 md:ps-6 md:pt-0'
                    : ''
                } ${index < benefits.length - 1 ? 'md:pe-6' : ''}`.trim()}
              >
                <span
                  aria-hidden="true"
                  className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary-strong/30 bg-selected text-primary-strong"
                >
                  <Icon size={18} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-ink">{title}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted">{body}</p>
                </div>
              </div>
            );
          })}
        </div>
      </Container>
    </section>
  );
}

function StepsSection({ lang, steps }: { lang: Lang; steps: readonly TextPair[] }): JSX.Element {
  const c = (ar: string, en: string): string => (lang === 'ar' ? ar : en);
  return (
    <section
      id="how"
      className="border-y border-border bg-surface py-10 md:py-14"
      aria-labelledby="how-title"
    >
      <Container>
        <div className="text-start">
          <h2
            id="how-title"
            tabIndex={-1}
            className="scroll-mt-[100px] text-[clamp(26px,2.6vw,32px)] font-extrabold text-ink"
          >
            {c('إزاي فايق بتشتغل في 3 خطوات؟', 'Enroll in three steps')}
          </h2>
          <p className="mt-2 max-w-[56ch] text-sm font-semibold text-primary-strong sm:text-base">
            {c('من اختيار الكورس لحد أول درس', 'From choosing a course to your first lesson')}
          </p>
        </div>
        <ol className="mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:grid md:grid-cols-3 md:gap-8 md:overflow-visible md:pb-0">
          {steps.map(([title, body], index) => (
            <li
              key={title}
              className="shrink-0 basis-[85%] snap-start border-t border-border pt-5 text-start sm:basis-[46%] md:basis-auto md:shrink"
            >
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary-strong/35 bg-selected text-sm font-extrabold tabular-nums text-primary-strong"
                >
                  {lang === 'ar' ? ['١', '٢', '٣'][index] : `0${index + 1}`}
                </span>
                <h3 className="text-lg font-extrabold text-ink">{title}</h3>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted">{body}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

function FaqSection({ lang, faqs }: { lang: Lang; faqs: readonly TextPair[] }): JSX.Element {
  const c = (ar: string, en: string): string => (lang === 'ar' ? ar : en);
  return (
    <section className="py-10 md:py-14" aria-labelledby="faq-title">
      <Container>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-[0.8fr_1.2fr] md:gap-12">
          <div className="text-start">
            <h2 id="faq-title" className="text-[clamp(26px,2.6vw,32px)] font-extrabold text-ink">
              {c('أسئلة ممكن تخطر على بالك', 'Useful answers')}
            </h2>
            <p className="mt-2 text-sm font-bold text-primary-strong">
              {c('قبل الاشتراك', 'Before you enroll')}
            </p>
            <p className="my-3 text-sm leading-relaxed text-muted">
              {c(
                'محتاج مساعدة في اختيار الكورس أو شحن المحفظة؟',
                'Need help choosing a course or adding funds?',
              )}
            </p>
            <a
              className="inline-flex min-h-[44px] items-center text-sm font-bold text-ink underline underline-offset-4 transition-colors hover:text-primary-strong"
              href={publicHref('#/support', lang)}
            >
              {c('تواصل مع الدعم', 'Contact support')}
            </a>
          </div>
          <div className="divide-y divide-border rounded-2xl border border-border bg-surface px-4 sm:px-6">
            {faqs.map(([q, a]) => (
              <details key={q} className="group py-1 text-start">
                <summary className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 py-3.5 text-sm font-bold text-ink sm:text-base">
                  <span>{q}</span>
                  <IconChevronDown
                    size={18}
                    className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180"
                  />
                </summary>
                <p className="pb-4 text-sm leading-relaxed text-muted">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}

function ClosingCtaSection({ lang }: { lang: Lang }): JSX.Element {
  const c = (ar: string, en: string): string => (lang === 'ar' ? ar : en);
  return (
    <section
      className="border-t border-border bg-elevated py-8 md:py-10"
      aria-label={c('اختار كورسك', 'Choose your course')}
    >
      <Container>
        <div className="flex flex-wrap items-center justify-between gap-5">
          <h2 className="text-xl font-extrabold text-ink sm:text-2xl">
            {c('بلاش حفظ… افهم البرمجة واكتب الكود بإيدك.', 'Find the right course for your studies.')}
          </h2>
          <a
            className="inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-transparent bg-primary px-6 py-2.5 text-sm font-extrabold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed sm:text-base"
            href={publicHref('#/courses', lang)}
          >
            <span>{c('تصفّح كل الكورسات', 'View all courses')}</span>
            <IconArrowEnd size={18} />
          </a>
        </div>
      </Container>
    </section>
  );
}

function FoundersSection({
  lang,
  founderStories,
}: {
  lang: Lang;
  founderStories: FounderStory[];
}): JSX.Element {
  const c = (ar: string, en: string): string => (lang === 'ar' ? ar : en);
  return (
    <section
      className="border-t border-border bg-surface py-10 md:py-14"
      aria-labelledby="founders-title"
    >
      <Container>
        <div className="mb-7 max-w-2xl text-start">
          <h2
            id="founders-title"
            className="text-start text-[clamp(26px,2.6vw,32px)] font-extrabold text-ink"
          >
            <bdi dir="ltr">ALI · TAHA · SAIF</bdi>
          </h2>
          <p className="mt-2 text-sm font-bold text-primary-strong">
            {c('الفريق اللي بيبني FAYQ سوا', 'The team building FAYQ together')}
          </p>
          <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">
            {c(
              'إحنا التلاتة مؤسسين وبنبني FAYQ سوا بهدف واحد.',
              'All three of us are founders, building FAYQ together around one shared goal.',
            )}
          </p>
        </div>
        <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:grid md:grid-cols-2 md:gap-6 md:overflow-visible md:pb-0">
          {founderStories.map((story) => (
            <article
              key={story.key}
              className="shrink-0 basis-[88%] snap-start overflow-hidden rounded-2xl border border-border bg-elevated sm:basis-[46%] md:basis-auto md:shrink"
            >
              <img
                src={story.image}
                srcSet={story.srcSet}
                sizes="(max-width: 768px) calc(100vw - 32px), 600px"
                alt={story.alt}
                className="block h-auto w-full bg-player"
                width={1280}
                height={512}
                loading="lazy"
                decoding="async"
              />
              <div className="grid gap-5 p-5 text-start sm:p-6">
                {story.founders.map((founder) => (
                  <div key={founder.name}>
                    <h3 className="text-lg font-extrabold text-ink sm:text-xl">
                      <bdi dir="ltr">{founder.name}</bdi>
                    </h3>
                    <p className="mt-1 text-sm font-bold text-primary-strong">{founder.title}</p>
                    <p className="mt-2.5 text-sm leading-relaxed text-muted">{founder.description}</p>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </Container>
    </section>
  );
}

export function HomePage({ onSelectCourse }: { onSelectCourse: (slug: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const { user } = useAuth();
  const [grade, setGrade] = useState('');
  const c = (ar: string, en: string): string => (lang === 'ar' ? ar : en);

  function jumpTo(id: string): void {
    const title = document.getElementById(id);
    title?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
    title?.focus({ preventScroll: true });
  }

  const benefits: TextPair[] = [
    [
      c('دروس مسجّلة', 'Recorded lessons'),
      c(
        'اتفرج في وقتك، وارجع للشرح تاني طول فترة اشتراكك.',
        'Watch on your schedule and revisit explanations during your access period.',
      ),
    ],
    [
      c('تقدّمك محفوظ', 'Saved progress'),
      c(
        'تابع الدروس اللي خلّصتها واللي فاضلك من صفحة كورساتي.',
        'Keep track of completed lessons in your learning space.',
      ),
    ],
    [
      c('تفاصيل واضحة', 'Clear access terms'),
      c('السعر ومدة الاشتراك مكتوبين بوضوح قبل ما تشترك.', 'Review the price and access terms before enrolling.'),
    ],
  ];

  const steps: TextPair[] = [
    [
      c('اختار الكورس', 'Choose a course'),
      c(
        'راجع الصف الدراسي والترم ووصف الكورس، وشوف السعر ومدة الاشتراك قبل ما تبدأ.',
        'Check the grade, term, description, price and access terms.',
      ),
    ],
    [
      c('اشحن رصيدك لو الكورس مدفوع', 'Add funds if needed'),
      c(
        'للكورسات المدفوعة، ابعت طلب شحن بصورة إيصال التحويل. الإدارة بتراجع الإيصال وتتأكد منه قبل ما تضيف الرصيد لمحفظتك.',
        'For paid courses, submit a recharge request and transfer proof. An admin reviews it before crediting your wallet.',
      ),
    ],
    [
      c('أكّد اشتراكك وابدأ مذاكرة', 'Enroll and start learning'),
      c(
        'ادخل على صفحة الكورس وأكّد اشتراكك بنفسك، وبعدها افتح دروسك من «كورساتي». خلي بالك: الموافقة على الشحن بتضيف الرصيد لمحفظتك بس ومش بتشتركلك في الكورس تلقائي.',
        'Enroll from the course offer, then open your lessons in My learning. Recharge approval alone does not enroll you.',
      ),
    ],
  ];

  const faqs: TextPair[] = [
    [
      c('هل الدروس مناسبة للمبتدئين؟', 'Are the lessons suitable for beginners?'),
      c(
        'راجع وصف الكورس قبل ما تشترك؛ لأن المستوى والمحتوى بيختلفوا من كورس للتاني.',
        'Read the course description before enrolling; the level and content vary between courses.',
      ),
    ],
    [
      c('الدروس مباشرة ولا مسجّلة؟', 'Are lessons live or recorded?'),
      c(
        'كل الدروس مسجّلة — مفيش حصص مباشرة — وتقدر ترجع للشرح في أي وقت طول فترة اشتراكك في الكورس.',
        'Lessons are recorded and can be revisited while your course access is valid.',
      ),
    ],
    [
      c('مدة الاشتراك في الكورس قد إيه؟', 'How long can I access a course?'),
      c(
        'كل كورس بيوضّح مدته قبل الاشتراك: يا إما عدد أيام محدد بيبدأ من وقت الشراء، أو موعد ثابت لنهاية الترم أو السنة، أو اشتراك مفتوح من غير انتهاء لحد ما الإدارة تحذف الكورس نهائيًا. أما الباقات فبيكون ليها موعد انتهاء واحد مشترك ومكتوب في صفحتها.',
        'Each offer states its terms: a duration from purchase, a fixed term or year deadline, or no expiry until permanent course removal. Packages state one shared deadline.',
      ),
    ],
    [
      c('إزاي أشترك في كورس مجاني أو مدفوع؟', 'How do I enroll in a free or paid course?'),
      c(
        'الكورس المجاني مش بيحتاج رصيد؛ ادخل على صفحته وأكّد الاشتراك على طول. أما الكورس المدفوع، فلو رصيدك مش مكفّي اشحن المحفظة الأول واستنّى مراجعة الإدارة للتحويل، وبعد ما الرصيد ينزل ادخل أكّد اشتراكك في الكورس بنفسك.',
        'A free course needs no wallet funds; confirm enrollment from its offer. For a paid course, add funds if needed, wait for admin review, then confirm the course purchase yourself.',
      ),
    ],
  ];

  const founderStories: FounderStory[] = [
    {
      key: 'saif',
      image: saifBanner1280,
      srcSet: `${saifBanner640} 640w, ${saifBanner1280} 1280w`,
      alt: c(
        'سيف في مشهد إبداعي لتجهيز محتوى FAYQ.',
        'Saif in a creative FAYQ content production scene.',
      ),
      founders: [
        {
          name: 'SAIF',
          title: c('المؤسس وقائد التسويق والهوية الإبداعية', 'Founder & Marketing Lead'),
          description: c(
            'صاحب الفكرة اللي انطلقت منها FAYQ، وبيقود التوجّه التسويقي والهوية الإبداعية للمنصة، مع الإشراف على صناعة المحتوى والإنتاج المرئي والحملات الإعلانية.',
            'Originator of the FAYQ vision, leading marketing strategy, creative identity, content production, visual direction, and advertising campaigns.',
          ),
        },
      ],
    },
    {
      key: 'ali-taha',
      image: aliTahaBanner1280,
      srcSet: `${aliTahaBanner640} 640w, ${aliTahaBanner1280} 1280w`,
      alt: c(
        'علي وطه بيشتغلوا سوا في البرمجة والتعلّم في مشهد لـ FAYQ.',
        'Ali and Taha collaborating on programming and learning in a FAYQ scene.',
      ),
      founders: [
        {
          name: 'ALI · TAHA',
          title: c(
            'المؤسسان وقائدا التطوير التقني والمحتوى التعليمي',
            'Founders & Technology and Education Leads',
          ),
          description: c(
            'علي وطه بيطوّروا منصة FAYQ وتجربتها التعليمية سوا، وبيجمعوا بين تطوير المنصة تقنيًا وتجهيز كورسات بتبسّط البرمجة لطلاب المرحلة الثانوية خطوة بخطوة.',
            'Ali and Taha build the FAYQ platform and its learning experience together, combining software engineering with step-by-step programming courses tailored for high school students.',
          ),
        },
      ],
    },
  ];

  return (
    <main id="main">
      <HeroSection
        lang={lang}
        slogan={t.slogan}
        userRole={user?.role ?? null}
        grade={grade}
        onSelectGrade={(value) => {
          setGrade(value);
          jumpTo('catalog-title');
        }}
        onJumpToHow={() => jumpTo('how-title')}
      />
      <BenefitsSection lang={lang} benefits={benefits} />
      <PublicCatalogSections
        onSelect={onSelectCourse}
        compact
        compactGrade={grade}
        onCompactGradeChange={setGrade}
      />
      <StepsSection lang={lang} steps={steps} />
      <FaqSection lang={lang} faqs={faqs} />
      <ClosingCtaSection lang={lang} />
      <FoundersSection lang={lang} founderStories={founderStories} />
    </main>
  );
}
