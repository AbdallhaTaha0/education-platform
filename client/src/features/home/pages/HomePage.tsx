import { useState } from 'react';
import { publicHref } from '../../../seo/paths';
import { IconArrowEnd, IconChevronDown } from '../../../components/ui/Icons';
import { useLang } from '../../../i18n';
import { useAuth } from '../../../auth';
import { gradeLabel } from '../../academic/model';
import { homeHeroImage, homeHeroImageSrcSet, homeHeroImageSizes } from '../../../seo/metadata';
import { getHomeFaqs } from '../faqData';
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
        'شاهد الدروس في الوقت الذي يناسبك، وعُد إلى أي شرح طوال فترة اشتراكك في الدورة.',
        'Watch on your own schedule and revisit any explanation throughout your access period.',
      ),
    ],
    [
      c('تقدّمك محفوظ تلقائيًا', 'Saved learning progress'),
      c(
        'تابع الدروس المكتملة والمتبقية من صفحة «دوراتي» وأكمل من آخر نقطة توقّفت عندها.',
        'Track completed and remaining lessons in My Learning and resume right where you left off.',
      ),
    ],
    [
      c('تفاصيل سعر ومدة واضحة', 'Transparent price & access'),
      c(
        'السعر بالجنيه المصري ومدة الاشتراك موضّحان بدقة في صفحة كل دورة قبل الاشتراك.',
        'Every course clearly states its EGP price and exact access terms before you enroll.',
      ),
    ],
  ];

  const steps: TextPair[] = [
    [
      c('اختر الصف والدورة', 'Choose your grade & course'),
      c(
        'راجع الصف الدراسي والفصل ووصف الدورة، وتعرّف على السعر ومدة الاشتراك قبل البدء.',
        'Review the grade, term, syllabus overview, price in EGP, and access duration before starting.',
      ),
    ],
    [
      c('اشحن المحفظة للدورات المدفوعة', 'Recharge wallet for paid courses'),
      c(
        'للدورات المدفوعة، أرسل طلب شحن مرفقًا بإيصال التحويل (فودافون كاش أو إنستاباي). تراجع الإدارة الإيصال وتتحقّق منه قبل إضافة الرصيد.',
        'For paid courses, submit a recharge request with transfer proof (Vodafone Cash or InstaPay). An admin verifies it before crediting your wallet.',
      ),
    ],
    [
      c('أكّد اشتراكك وابدأ التعلّم', 'Confirm enrollment & start'),
      c(
        'انتقل إلى صفحة الدورة وأكّد الاشتراك بنفسك، ثم افتح دروسك من «دوراتي». الموافقة على الشحن تضيف الرصيد فقط ولا تشترك تلقائيًا.',
        'Confirm enrollment yourself on the course page, then open your lessons in My Learning. Wallet approval credits funds only and never auto-enrolls.',
      ),
    ],
  ];

  const faqs: TextPair[] = getHomeFaqs(lang);

  const founderStories: FounderStory[] = [
    {
      key: 'saif',
      image: saifBanner1280,
      srcSet: `${saifBanner640} 640w, ${saifBanner1280} 1280w`,
      alt: c('سيف في مشهد إبداعي لإعداد محتوى FAYQ.', 'Saif in a creative FAYQ content production scene.'),
      name: 'SAIF',
      title: c('المؤسس وقائد التسويق والهوية الإبداعية', 'Founder & Marketing Lead'),
      description: c(
        'صاحب الفكرة التي انطلقت منها FAYQ، ويقود التوجّه التسويقي والهوية الإبداعية للمنصة، مع الإشراف على صناعة المحتوى والإنتاج المرئي والحملات الإعلانية.',
        'Originator of the FAYQ vision, leading marketing strategy, creative identity, content production, visual direction, and advertising campaigns.',
      ),
    },
    {
      key: 'ali-taha',
      image: aliTahaBanner1280,
      srcSet: `${aliTahaBanner640} 640w, ${aliTahaBanner1280} 1280w`,
      alt: c('علي وطه يتعاونان في البرمجة والتعلّم ضمن مشهد لمنصة FAYQ.', 'Ali and Taha collaborating on programming and learning in a FAYQ scene.'),
      name: 'ALI · TAHA',
      title: c('المؤسسان وقائدا التطوير التقني والمحتوى التعليمي', 'Founders & Technology and Education Leads'),
      description: c(
        'يعمل علي وطه معًا على تطوير منصة FAYQ وتجربتها التعليمية، ويجمعان بين الهندسة البرمجية وإعداد دورات تبسّط البرمجة لطلاب المرحلة الثانوية خطوة بخطوة.',
        'Ali and Taha build the FAYQ platform and its learning experience together, combining software engineering with step-by-step programming courses tailored for high school students.',
      ),
    },
  ];

  return (
    <main id="main" className="hl-root">
      {/* 1. Editorial Hero */}
      <section className="hl-hero" aria-labelledby="hero-title">
        <div className="hl-wrap">
          <div className="hl-hero__copy">
            <h1 id="hero-title" className="hl-hero__title">
              {c('افهم البرمجة بوضوح.', 'Understand programming.')}{' '}
              <em>{c('وأكمل دراستك بثقة.', 'Study with confidence.')}</em>
            </h1>
            <p className="hl-hero__lead">
              {c(
                'دورات البرمجة والذكاء الاصطناعي مسجّلة لطلاب الصفين الأول والثاني الثانوي (عربي ولغات). افهم كل فكرة واكتب الكود بنفسك، وتدرّب باختبارات وواجبات مصحّحة في الوقت الذي يناسبك.',
                'Recorded Programming & AI courses for first and second secondary students (Arabic & Languages). Understand every concept, practice with real quizzes and graded homework, and learn on your schedule.',
              )}
            </p>
            <div className="hl-hero__actions">
              <a className="hl-btn-pill" href={publicHref('#/courses', lang)}>
                <span>{c('تصفّح الدورات', 'Browse courses')}</span>
                <IconArrowEnd size={18} />
              </a>
              {user ? (
                <a className="hl-btn-ghost-pill" href={workspaceHref}>
                  {user.role === 'ADMIN' ? c('لوحة الإدارة', 'My workspace') : c('دوراتي', 'My workspace')}
                </a>
              ) : (
                <a className="hl-btn-ghost-pill" href="#/register">
                  {c('ابدأ الآن مجانًا', 'Start free now')}
                </a>
              )}
            </div>
            <p className="hl-hero__reassure">
              {c(
                'دورة تمهيدية مجانية · معاينة للدرس الأول · دون بطاقة بنكية',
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
                'علي وطه وسيف يتعاونون حول حاسوب محمول في مشهد تعليمي وتقني لمنصة FAYQ.',
                'Ali, Taha and Saif collaborating around a laptop in a FAYQ learning and technology scene.',
              )}
              className="hl-showcase__img"
              width={1280}
              height={549}
              {...({ fetchpriority: 'high' } as Record<string, string>)}
            />
            <figcaption className="hl-showcase__bar">
              <span className="hl-showcase__meta">
                {c('ابدأ بثقة · شرح البرمجة والذكاء الاصطناعي (عربي ولغات)', 'Start right · Programming & AI for Arabic & Languages')}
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
                {c('كيف تعمل FAYQ في ٣ خطوات؟', 'Enroll in three steps')}
              </h2>
              <p className="hl-section__sub">
                {c('من اختيار الدورة حتى الدرس الأول', 'From choosing a course to your first lesson')}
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
              <img src={vodafoneLogo} alt="Vodafone Cash" width={24} height={24} />
              <span>{c('فودافون كاش', 'Vodafone Cash')}</span>
            </span>
            <span className="hl-pay-badge">
              <img src={instapayLogo} alt="InstaPay" width={24} height={24} />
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
                  'نحن المؤسسون الثلاثة، نبني FAYQ معًا لهدف واحد.',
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
                  loading="eager"
                  decoding="sync"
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
                {c('أسئلة شائعة', 'Useful answers')}
              </h2>
              <p className="hl-section__sub">
                {c(
                  'هل تحتاج إلى مساعدة في اختيار الدورة أو شحن المحفظة؟',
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
      <section className="hl-section" style={{ paddingTop: 12 }} aria-label={c('اختر دورتك', 'Choose your course')}>
        <div className="hl-wrap">
          <div className="hl-closing-box">
            <div>
              <h2>{c('ابدأ رحلتك في البرمجة بفهم عميق وتطبيق عملي.', 'Find the right course for your studies.')}</h2>
              <p>
                {c(
                  'دورة تمهيدية مجانية · معاينة للدرس الأول · دون بطاقة بنكية — ابدأ الآن على FAYQ.',
                  'Free starter course · Free first-lesson preview · No credit card needed.',
                )}
              </p>
            </div>
            <div className="hl-closing-actions">
              <a className="hl-btn-cyan-light" href={publicHref('#/courses', lang)}>
                <span>{c('تصفّح جميع الدورات', 'View all courses')}</span>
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
