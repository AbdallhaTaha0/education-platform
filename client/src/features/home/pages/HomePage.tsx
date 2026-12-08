import { useState } from 'react';
import { publicHref } from '../../../seo/paths';
import { IconArrowEnd, IconChevronDown } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import { useAuth } from '../../../auth';
import { gradeLabel } from '../../academic/model';
import { homeHeroImage, homeHeroImageSrcSet, homeHeroImageSizes } from '../../../seo/metadata';
import aliTahaBanner640 from '../../../assets/fayq-ali-taha-640.webp';
import aliTahaBanner1280 from '../../../assets/fayq-ali-taha-1280.webp';
import saifBanner640 from '../../../assets/fayq-saif-640.webp';
import saifBanner1280 from '../../../assets/fayq-saif-1280.webp';
import vodafoneLogo from '../../../assets/payments/vodafone.svg';
import instapayLogo from '../../../assets/payments/instapay.png';
import { HomeCourseCarousel } from '../components/HomeCourseCarousel';
import '../styles/homeLanding.css';

type TextPair = readonly [string, string];

interface FounderStory {
  key: string;
  image: string;
  srcSet: string;
  alt: string;
  name: string;
  title: string;
  description: string;
}

export function HomePage({ onSelectCourse }: { onSelectCourse: (slug: string) => void }): JSX.Element {
  const { t, lang } = useLang();
  const { user } = useAuth();
  const [grade, setGrade] = useState('');
  const ar = lang === 'ar';
  const c = (arText: string, enText: string): string => (ar ? arText : enText);
  const workspaceHref = user?.role === 'ADMIN' ? '#/admin/summary' : '#/dashboard';

  function jumpTo(id: string): void {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({
      behavior:
        typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      block: 'start',
    });
    target.focus({ preventScroll: true });
  }

  const benefits: TextPair[] = [
    [
      c('دروس مسجّلة بوضوح', 'Clear recorded lessons'),
      c(
        'اتفرج في الوقت اللي يناسبك، وارجع لأي شرح تاني طول فترة اشتراكك في الكورس.',
        'Watch on your own schedule and revisit any explanation throughout your access period.',
      ),
    ],
    [
      c('تقدّمك محفوظ تلقائيًا', 'Saved learning progress'),
      c(
        'تابع الدروس اللي خلّصتها واللي فاضلك من صفحة «كورساتي» وكمّل من آخر نقطة وقفت عندها.',
        'Track completed and remaining lessons in My Learning and resume right where you left off.',
      ),
    ],
    [
      c('تفاصيل سعر ومدة واضحة', 'Transparent price & access'),
      c(
        'السعر بالجنيه المصري ومدة الاشتراك مكتوبين بوضوح في صفحة كل كورس قبل ما تشترك.',
        'Every course clearly states its EGP price and exact access terms before you enroll.',
      ),
    ],
  ];

  const steps: TextPair[] = [
    [
      c('اختار الصف والكورس', 'Choose your grade & course'),
      c(
        'راجع الصف الدراسي والترم ووصف الكورس، وشوف السعر ومدة الاشتراك قبل ما تبدأ.',
        'Review the grade, term, syllabus overview, price in EGP, and access duration before starting.',
      ),
    ],
    [
      c('اشحن المحفظة لو الكورس مدفوع', 'Recharge wallet for paid courses'),
      c(
        'للكورسات المدفوعة، ابعت طلب شحن بصورة إيصال التحويل (فودافون كاش أو إنستاباي). الإدارة بتراجع الإيصال وتتأكد منه قبل إضافة الرصيد.',
        'For paid courses, submit a recharge request with transfer proof (Vodafone Cash or InstaPay). An admin verifies it before crediting your wallet.',
      ),
    ],
    [
      c('أكّد اشتراكك وابدأ مذاكرة', 'Confirm enrollment & start'),
      c(
        'ادخل على صفحة الكورس وأكّد الاشتراك بنفسك، وبعدها افتح دروسك من «كورساتي». الموافقة على الشحن بتضيف الرصيد فقط ولا تشترك تلقائيًا.',
        'Confirm enrollment yourself on the course page, then open your lessons in My Learning. Wallet approval credits funds only and never auto-enrolls.',
      ),
    ],
  ];

  const faqs: TextPair[] = [
    [
      c('هل الدروس مناسبة للمبتدئين؟', 'Are the lessons suitable for beginners?'),
      c(
        'راجع وصف الكورس قبل ما تشترك؛ لأن المستوى والمحتوى بيختلفوا من كورس للتاني حسب الصف الدراسي والترم.',
        'Read the course description before enrolling; the level and content vary by grade and term.',
      ),
    ],
    [
      c('الدروس مباشرة ولا مسجّلة؟', 'Are lessons live or recorded?'),
      c(
        'كل الدروس مسجّلة — مفيش حصص مباشرة — وتقدر ترجع للشرح في أي وقت طول فترة اشتراكك في الكورس.',
        'All lessons are recorded — there are no live classes — so you can revisit explanations anytime while your access is active.',
      ),
    ],
    [
      c('مدة الاشتراك في الكورس قد إيه؟', 'How long can I access a course?'),
      c(
        'كل كورس بيوضّح مدته قبل الاشتراك: يا إما عدد أيام محدد بيبدأ من وقت الشراء، أو موعد ثابت لنهاية الترم أو السنة، أو اشتراك مفتوح من غير انتهاء لحد ما الإدارة تحذف الكورس نهائيًا. أما الباقات فبيكون ليها موعد انتهاء واحد مشترك ومكتوب في صفحتها.',
        'Each offer states its exact access terms: a duration from purchase, a fixed term or year deadline, or open access until permanent course removal. Packages state one shared deadline.',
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
      alt: c('سيف في مشهد إبداعي لتجهيز محتوى FAYQ.', 'Saif in a creative FAYQ content production scene.'),
      name: 'SAIF',
      title: c('المؤسس وقائد التسويق والهوية الإبداعية', 'Founder & Marketing Lead'),
      description: c(
        'صاحب الفكرة اللي انطلقت منها FAYQ، وبيقود التوجّه التسويقي والهوية الإبداعية للمنصة، مع الإشراف على صناعة المحتوى والإنتاج المرئي والحملات الإعلانية.',
        'Originator of the FAYQ vision, leading marketing strategy, creative identity, content production, visual direction, and advertising campaigns.',
      ),
    },
    {
      key: 'ali-taha',
      image: aliTahaBanner1280,
      srcSet: `${aliTahaBanner640} 640w, ${aliTahaBanner1280} 1280w`,
      alt: c('علي وطه بيشتغلوا سوا في البرمجة والتعلّم في مشهد لـ FAYQ.', 'Ali and Taha collaborating on programming and learning in a FAYQ scene.'),
      name: 'ALI · TAHA',
      title: c('المؤسسان وقائدا التطوير التقني والمحتوى التعليمي', 'Founders & Technology and Education Leads'),
      description: c(
        'علي وطه بيطوّروا منصة FAYQ وتجربتها التعليمية سوا، وبيجمعوا بين تطوير المنصة تقنيًا وتجهيز كورسات بتبسّط البرمجة لطلاب المرحلة الثانوية خطوة بخطوة.',
        'Ali and Taha build the FAYQ platform and its learning experience together, combining software engineering with step-by-step programming courses tailored for high school students.',
      ),
    },
  ];

  return (
    <main id="main" className="hl-root select-none">
      {/* 1. Editorial Hero */}
      <section className="hl-hero" aria-labelledby="hero-title">
        <div className="hl-wrap">
          <div className="hl-hero__copy">
            <h1 id="hero-title" className="hl-hero__title">
              {c('افهم البرمجة صح.', 'Understand programming.')}{' '}
              <em>{c('وكمّل مذاكرتك بثقة.', 'Study with confidence.')}</em>
            </h1>
            <p className="hl-hero__lead">
              {c(
                'كورسات Programming & AI مسجّلة لأولى وتانية ثانوي (عربي ولغات). افهم الفكرة واكتب الكود بإيدك، وحل اختبارات وواجبات بتصحيح فعلي في الوقت اللي يناسبك.',
                'Recorded Programming & AI courses for first and second secondary students (Arabic & Languages). Understand every concept, practice with real quizzes and graded homework, and learn on your schedule.',
              )}
            </p>
            <div className="hl-hero__actions">
              <a className="hl-btn-pill" href={publicHref('#/courses', lang)}>
                <span>{c('تصفّح الكورسات', 'Browse courses')}</span>
                <IconArrowEnd size={18} />
              </a>
              {user ? (
                <a className="hl-btn-ghost-pill" href={workspaceHref}>
                  {user.role === 'ADMIN' ? c('لوحة الإدارة', 'My workspace') : c('كورساتي', 'My workspace')}
                </a>
              ) : (
                <a className="hl-btn-ghost-pill" href="#/register">
                  {c('ابدأ الآن مجانًا', 'Start free now')}
                </a>
              )}
            </div>
            <p className="hl-hero__reassure">
              {c(
                'كورس تجريبي مجاني · معاينة لأول درس · بدون فيزا',
                'Free starter course · Free first-lesson preview · No credit card needed',
              )}
            </p>
            <p className="hl-hero__slogan" data-testid="brand-slogan">
              {t.slogan}
            </p>
          </div>

          <figure className="hl-showcase">
            <img
              src={homeHeroImage}
              srcSet={homeHeroImageSrcSet}
              sizes={homeHeroImageSizes}
              alt={c(
                'علي وطه وسيف بيشتغلوا سوا على لابتوب في مشهد تعليمي وتقني لـ FAYQ.',
                'Ali, Taha and Saif collaborating around a laptop in a FAYQ learning and technology scene.',
              )}
              className="hl-showcase__img"
              width={1280}
              height={512}
              decoding="async"
            />
            <figcaption className="hl-showcase__bar">
              <span className="hl-showcase__meta">
                {c('ابدأ صح · شرح Programming & AI للغات والعربي', 'Start right · Programming & AI for Arabic & Languages')}
              </span>
              <div className="hl-grade-pills" role="group" aria-label={c('اختر صفّك الدراسي', 'Which grade are you in?')}>
                {[
                  { value: '', label: c('كل الصفوف', 'All grades') },
                  { value: 'FIRST_SECONDARY', label: gradeLabel('FIRST_SECONDARY', lang) },
                  { value: 'SECOND_SECONDARY', label: gradeLabel('SECOND_SECONDARY', lang) },
                ].map((option) => (
                  <button
                    key={option.value || 'all'}
                    type="button"
                    aria-pressed={grade === option.value}
                    onClick={() => {
                      setGrade(option.value);
                      jumpTo('catalog-title');
                    }}
                    className={`hl-grade-pill${grade === option.value ? ' hl-grade-pill--active' : ''}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* 2. Image-Backed Courses Carousel */}
      <HomeCourseCarousel
        grade={grade}
        onGradeChange={setGrade}
        onSelectCourse={onSelectCourse}
      />

      {/* 3. Trust Pillars */}
      <section className="hl-section hl-section--tinted" aria-label={c('التعلّم على فايق', 'Learning on FAYQ')}>
        <div className="hl-wrap">
          <div className="hl-pillars">
            {benefits.map(([title, body]) => (
              <div key={title} className="hl-pillar">
                <h2>{title}</h2>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. 3-Step Enrollment + Policy Callout */}
      <section id="how" className="hl-section" aria-labelledby="how-title">
        <div className="hl-wrap">
          <div className="hl-section__head">
            <div>
              <h2 id="how-title" tabIndex={-1} className="hl-section__title">
                {c('إزاي فايق بتشتغل في 3 خطوات؟', 'Enroll in three steps')}
              </h2>
              <p className="hl-section__sub">
                {c('من اختيار الكورس لحد أول درس', 'From choosing a course to your first lesson')}
              </p>
            </div>
          </div>

          <ol className="hl-steps">
            {steps.map(([title, body], index) => (
              <li key={title} className="hl-step-card">
                <span className="hl-step-num" aria-hidden="true">
                  {ar ? ['١', '٢', '٣'][index] : index + 1}
                </span>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>

          <div className="hl-policy-callout">
            {c(
              'ملاحظة مهمة: الموافقة على طلب الشحن تضيف الرصيد لمحفظتك فقط ولا تشترك تلقائيًا في أي كورس؛ الطالب يؤكّد الاشتراك بنفسه من صفحة الكورس.',
              'Important note: approving a recharge request credits your wallet only and never auto-enrolls you. You confirm each course enrollment yourself.',
            )}
          </div>

          <div className="hl-trust-payments">
            <span>{c('طرق شحن المحفظة المتاحة:', 'Wallet recharge methods:')}</span>
            <span className="hl-pay-badge">
              <img src={vodafoneLogo} alt="Vodafone Cash" />
              <span>{c('فودافون كاش', 'Vodafone Cash')}</span>
            </span>
            <span className="hl-pay-badge">
              <img src={instapayLogo} alt="InstaPay" />
              <span>{c('إنستاباي', 'InstaPay')}</span>
            </span>
          </div>
        </div>
      </section>

      {/* 5. Founders */}
      <section className="hl-section hl-section--tinted" aria-labelledby="founders-title">
        <div className="hl-wrap">
          <div className="hl-section__head">
            <div>
              <h2 id="founders-title" className="hl-section__title">
                <bdi dir="ltr">ALI · TAHA · SAIF</bdi>
              </h2>
              <p className="hl-section__sub">
                {c(
                  'إحنا التلاتة مؤسسين وبنبني FAYQ سوا بهدف واحد.',
                  'All three of us are founders, building FAYQ together around one shared goal.',
                )}
              </p>
            </div>
          </div>

          <div className="hl-founders">
            {founderStories.map((story) => (
              <article key={story.key} className="hl-founder-card">
                <img
                  src={story.image}
                  srcSet={story.srcSet}
                  sizes="(max-width: 720px) 100vw, 560px"
                  alt={story.alt}
                  width={1280}
                  height={512}
                  loading="lazy"
                  decoding="async"
                />
                <div className="hl-founder-card__body">
                  <h3><bdi dir="ltr">{story.name}</bdi></h3>
                  <p className="hl-founder-role">{story.title}</p>
                  <p className="hl-founder-bio">{story.description}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 6. FAQ */}
      <section className="hl-section" aria-labelledby="faq-title">
        <div className="hl-wrap">
          <div className="hl-section__head">
            <div>
              <h2 id="faq-title" className="hl-section__title">
                {c('أسئلة ممكن تخطر على بالك', 'Useful answers')}
              </h2>
              <p className="hl-section__sub">
                {c(
                  'محتاج مساعدة في اختيار الكورس أو شحن المحفظة؟',
                  'Need help choosing a course or adding funds?',
                )}
              </p>
            </div>
            <a className="hl-btn-secondary" href={publicHref('#/support', lang)}>
              {c('تواصل مع الدعم', 'Contact support')}
            </a>
          </div>

          <div className="hl-faq-grid">
            {faqs.map(([q, a]) => (
              <details key={q} className="hl-faq-item">
                <summary>
                  <span>{q}</span>
                  <IconChevronDown size={18} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Closing CTA */}
      <section className="hl-section" style={{ paddingTop: 12 }} aria-label={c('اختار كورسك', 'Choose your course')}>
        <div className="hl-wrap">
          <div className="hl-closing-box">
            <div>
              <h2>{c('بلاش حفظ… افهم البرمجة واكتب الكود بإيدك.', 'Find the right course for your studies.')}</h2>
              <p>
                {c(
                  'كورس تجريبي مجاني · معاينة لأول درس · بدون فيزا — ابدأ الآن على فايق.',
                  'Free starter course · Free first-lesson preview · No credit card needed.',
                )}
              </p>
            </div>
            <div className="hl-closing-actions">
              <a className="hl-btn-cyan-light" href={publicHref('#/courses', lang)}>
                <span>{c('تصفّح كل الكورسات', 'View all courses')}</span>
                <IconArrowEnd size={18} />
              </a>
              {!user ? (
                <a className="hl-btn-secondary" href="#/register">
                  {c('ابدأ الآن مجانًا', 'Start free now')}
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
