import { usePublicData } from '../../../seo/publicData';
import { publicHref } from '../../../seo/paths';
import { useAuth, apiFetch } from '../../../auth';
import { useEffect, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import type { PublicContact } from './SupportSettings';
import { useLang } from '../../../i18n';
import { useCodingIde } from '../../../features';
import { Card, Container } from '../../../components/ui/Card';
import {
  IconArrowEnd,
  IconArrowStart,
  IconInfo,
  IconLock,
  IconShield,
  IconSpark,
  IconWallet,
} from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';

type TopicKind = 'wallet' | 'locked' | 'ide';

function TopicIcon({ kind }: { kind: TopicKind }): JSX.Element {
  switch (kind) {
    case 'wallet':
      return <IconWallet size={18} />;
    case 'locked':
      return <IconLock size={18} />;
    case 'ide':
      return <IconSpark size={18} />;
  }
}

export function SupportPage(): JSX.Element {
  const codingEnabled = useCodingIde();
  const { lang } = useLang();
  const ar = lang === 'ar';
  const initial = usePublicData()?.contact;
  const [contact, setContact] = useState<PublicContact | null>(initial ?? null);
  const [loading, setLoading] = useState(initial === undefined);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (initial !== undefined && retry === 0) return;
    let active = true;
    setLoading(true);
    setFailed(false);
    void apiFetch<{ data: { contact: PublicContact | null } }>('/support/contact', {
      retryOnAuth: false,
    })
      .then((r) => {
        if (active) setContact(r.data.contact);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [retry, initial]);

  const helpTopics: { title: string; text: string; href: string; kind: TopicKind }[] = (
    [
      {
        title: ar ? 'الشحن والاشتراك' : 'Recharge and access',
        text: ar
          ? 'تراجع الإدارة إيصال التحويل أولًا قبل إضافة الرصيد إلى المحفظة. بعد الموافقة، اختر الدورة وأكّد الاشتراك بنفسك.'
          : 'An admin verifies your transfer before crediting the wallet. After approval, choose a course and purchase the appropriate offer.',
        href: '#/wallet',
        kind: 'wallet' as const,
      },
      {
        title: ar ? 'الدروس المقفلة' : 'Locked lessons',
        text: ar
          ? 'افتح التقييم المطلوب من قائمة الدروس واجتزه لفتح الدرس التالي. يتطلّب التشغيل أيضًا اشتراكًا ساريًا ودورة منشورة.'
          : 'Open the required assessment from the lesson outline and pass it. Playback needs active access and a published course.',
        href: '#/dashboard',
        kind: 'locked' as const,
      },
      {
        title: ar ? 'تشغيل الكود وإرسال الحل' : 'Run and Submit',
        text: ar
          ? 'زر «تشغيل» لتجربة الكود محليًا، أما «إرسال الحل» فيُقيّم إجابتك رسميًا مع إمكانية إعادة المحاولة. التدريب اليومي منفصل عن تقييمات الدروس.'
          : 'Run is a local experiment. Submit checks your answer officially; you can retry. Daily practice is separate from assessments.',
        href: '#/practice',
        kind: 'ide' as const,
      },
    ] satisfies { title: string; text: string; href: string; kind: TopicKind }[]
  ).filter((topic) => codingEnabled || topic.href !== '#/practice');

  const recoverySteps = ar
    ? [
        <>
          اضغط على{' '}
          <a href="#/forgot-password" className="font-bold text-primary-strong underline underline-offset-4">
            «نسيت كلمة المرور؟»
          </a>{' '}
          في صفحة تسجيل الدخول.
        </>,
        'أدخل البريد الإلكتروني (Gmail) أو رقم الهاتف المحمول المسجّل.',
        'افتح بريدك الإلكتروني (Gmail) وستجد رسالة من FAYQ؛ اضغط على الرابط (صالح لمدة 30 دقيقة فقط).',
        'اختر كلمة مرور جديدة واحفظها، ثم سجّل الدخول بها.',
      ]
    : [
        <>
          Tap{' '}
          <a href="#/forgot-password" className="font-bold text-primary-strong underline underline-offset-4">
            “Forgot your password?”
          </a>{' '}
          on the sign-in page.
        </>,
        'Enter the Gmail or mobile number you signed up with.',
        'Open your Gmail inbox for an email from FAYQ and tap the link (valid for 30 minutes only).',
        'Choose a new password, save it, and sign in with the new one.',
      ];

  return (
    <Container>
      <main id="main" className="mx-auto max-w-5xl py-8 text-start md:py-10">
        <div className="mb-6 max-w-[68ch]">
          <h1 className="page-title text-ink">{ar ? 'المساعدة والدعم' : 'Help and support'}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">
            {ar
              ? 'إجابات سريعة وطرق التواصل الرسمية لمساعدتك في حسابك وشحن المحفظة والدروس.'
              : 'Quick guidance and official support contacts for account access, wallet recharge, and lessons.'}
          </p>
        </div>

        <Card elevated className="rounded-2xl !p-5 sm:!p-6">
          <h2 className="flex items-center gap-2.5 text-xl font-extrabold text-ink">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-primary/30 bg-primary/15 text-primary-strong">
              <IconShield size={17} />
            </span>
            <span>{ar ? 'تسجيل الدخول وكلمة المرور' : 'Sign-in and password help'}</span>
          </h2>
          <div className="mt-3 max-w-[68ch] space-y-3 text-sm leading-relaxed text-muted sm:text-base">
            <p className="font-bold text-ink">
              {ar ? 'لاستعادة كلمة المرور، اتّبع الخطوات التالية:' : 'Forgot your password? Follow these steps:'}
            </p>
            <ol className="space-y-2.5">
              {recoverySteps.map((step, index) => (
                <li key={index} className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-primary-strong/35 bg-selected text-xs font-extrabold tabular-nums text-primary-strong"
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">{step}</span>
                </li>
              ))}
            </ol>
            <p>
              <strong className="text-ink">
                {ar ? 'هل يتعذّر عليك فتح بريدك الإلكتروني (Gmail)؟ ' : "Can't open your Gmail? "}
              </strong>
              {ar
                ? 'تواصل مع الدعم من رقم هاتفك المسجّل. سيطرح الفريق بضعة أسئلة للتحقّق من هويتك، ثم يزوّدك بكلمة مرور مؤقتة يُطلب منك تغييرها عند تسجيل الدخول.'
                : 'Contact support from your registered mobile number. They will ask a few quick questions to verify your identity and give you a temporary password that you will change on sign-in.'}
            </p>
            <p className="rounded-control border border-pending-fg/40 bg-pending-bg/50 px-3.5 py-2.5 text-xs font-semibold text-pending-fg sm:text-sm">
              {ar
                ? 'مهم: لن يطلب منك فريق الدعم كلمة المرور أبدًا. لا تشاركها مع أي شخص.'
                : 'Important: support will never ask for your password. Never share it with anyone.'}
            </p>
          </div>
          <div className="mt-5">
            {loading ? (
              <Loading text={ar ? 'جاري تحميل بيانات التواصل…' : 'Loading contact details…'} />
            ) : failed ? (
              <div>
                <Notice kind="error">
                  {ar
                    ? 'تعذّر تحميل بيانات التواصل حاليًا. يرجى المحاولة مرة أخرى.'
                    : 'Could not load contact details. Please retry.'}
                </Notice>
                <Button variant="secondary" onClick={() => setRetry((n) => n + 1)}>
                  {ar ? 'إعادة المحاولة' : 'Retry'}
                </Button>
              </div>
            ) : contact ? (
              <dl
                data-testid="public-support-contact"
                className="grid gap-4 rounded-control border border-border bg-field p-4 sm:grid-cols-2"
              >
                <div>
                  <dt className="text-xs font-bold text-muted">
                    {ar ? 'البريد الإلكتروني' : 'Email'}
                  </dt>
                  <dd className="mt-1">
                    <a
                      dir="ltr"
                      className="inline-flex min-h-[44px] items-center break-all font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
                      href={`mailto:${encodeURIComponent(contact.email)}`}
                    >
                      {contact.email}
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-muted">{ar ? 'رقم الهاتف' : 'Phone'}</dt>
                  <dd className="mt-1">
                    <a
                      dir="ltr"
                      className="inline-flex min-h-[44px] items-center font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
                      href={`tel:${contact.phone}`}
                    >
                      {contact.phone}
                    </a>
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-bold text-muted">
                    {ar ? 'العنوان في مصر' : 'Location in Egypt'}
                  </dt>
                  <dd className="mt-1 font-bold text-ink">
                    {(ar ? contact.addressAr || contact.addressEn : contact.addressEn || contact.addressAr) ||
                      (ar
                        ? 'جمهورية مصر العربية — منصة تعليمية إلكترونية عبر الإنترنت (لا يوجد مقر على أرض الواقع)'
                        : 'Egypt — Online educational platform (no physical walk-in office)')}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="space-y-3">
                <Notice kind="info">
                  {ar
                    ? 'لم تُضَف بيانات التواصل الخاصة بالدعم بعد. ستظهر هنا فور إضافتها من الإدارة.'
                    : 'Support contact details are not configured yet. Once added by an admin, they will appear here.'}
                </Notice>
                <div className="flex flex-wrap gap-3">
                  <a
                    href="#/forgot-password"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover"
                  >
                    <span>{ar ? 'استعادة كلمة المرور' : 'Reset password'}</span>
                    <IconArrowEnd size={16} />
                  </a>
                  <a
                    href={publicHref('#/courses', lang)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border-strong bg-elevated px-4 py-2 text-sm font-bold text-ink no-underline transition-colors hover:border-primary-strong"
                  >
                    <span>{ar ? 'تصفّح الدورات' : 'Browse courses'}</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        </Card>

        <div className={`mt-6 grid gap-4 ${helpTopics.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          {helpTopics.map((topic) => (
            <Card key={topic.href} className="flex flex-col rounded-2xl !p-5">
              <h2 className="flex items-center gap-2.5 text-lg font-extrabold text-ink">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border bg-elevated text-primary-strong">
                  <TopicIcon kind={topic.kind} />
                </span>
                <span>{topic.title}</span>
              </h2>
              <p className="my-3 max-w-[68ch] flex-1 text-sm leading-relaxed text-muted">
                {topic.text}
              </p>
              <a
                href={topic.href}
                className="inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-border-strong bg-elevated px-4 py-2 text-sm font-bold text-primary-strong no-underline transition-colors hover:border-primary-strong hover:bg-interactive"
              >
                <span>{ar ? `افتح: ${topic.title}` : `Open ${topic.title}`}</span>
                <IconArrowEnd size={16} />
              </a>
            </Card>
          ))}
        </div>
      </main>
    </Container>
  );
}

const policyDrafts = [
  {
    key: 'terms',
    ar: 'شروط الاستخدام',
    en: 'Terms of use',
    bodyAr:
      'تقدم منصة FAYQ كورسات برمجة مسجلة. تتطلب المشاهدة حساب طالب واشتراكًا ساريًا. يوضح كل عرض سعره ومدة اشتراكه قبل الشراء، وتتوفر المنصة باللغتين العربية والإنجليزية. ما زال مطلوبًا من المالك استكمال: اسم الجهة القانونية وبيانات التواصل الرسمية، وشروط الأهلية وموافقة ولي الأمر عند اللزوم، وحقوق استخدام المحتوى، وقواعد الحساب وتسوية المنازعات والقانون المختص.',
    bodyEn:
      'FAYQ offers recorded programming courses. Viewing requires a student account and active access. Each offer displays its price and access terms before purchase. Arabic and English are available. Owner input required: legal entity/contact details, eligibility and any parental-consent requirements, content-use rights, account rules, dispute handling and governing law.',
  },
  {
    key: 'privacy',
    ar: 'الخصوصية',
    en: 'Privacy',
    bodyAr:
      'تستخدم المنصة بيانات الحساب وسجلات الشحن والشراء والاشتراك وتقدّم التعلم وإجابات التقييمات لتقديم الخدمة. تُحفظ بيانات تسجيل الدخول في ملفات تعريف ارتباط آمنة (Cookies)، بينما تُحفظ تفضيلات اللغة والمظهر في المتصفح. وتتم حماية الفيديو عبر خدمة خارجية مستقلة. ما زال مطلوبًا من المالك تحديد: هوية مسؤول البيانات وطرق التواصل معه، وأسماء مزوّدي الخدمة الفعليين ومواقع المعالجة، ومدد الاحتفاظ والأساس القانوني وآليات طلبات البيانات وسياسة التعامل مع بيانات الطلاب دون سن الرشد.',
    bodyEn:
      "The platform uses account information, recharge/purchase/subscription records, learning progress and assessment answers to provide the service. Session credentials use cookies; language/theme preferences are stored in the browser. Video protection is an independent external service. Owner input required: data-controller identity/contact, actual providers and processing locations, retention schedules, legal basis, request procedures and handling of minors' information.",
  },
  {
    key: 'refunds',
    ar: 'الاسترداد',
    en: 'Refunds',
    bodyAr:
      'شحن المحفظة يتم يدويًا بالجنيه المصري ويتطلب مراجعة الإدارة قبل إضافة الرصيد. يحتفظ إيصال الشراء بالسعر وشروط الاشتراك المدفوعة وقت الشراء. ولا تحدد هذه المسودة حقًا أو مهلة أو مبلغًا للاسترداد. ما زال مطلوبًا من المالك تحديد: شروط الاستحقاق، والمهلة الزمنية، والاستثناءات، وخطوات تقديم الطلب، وقناة التواصل، ومدة المعالجة، وآلية رد المبالغ، وذلك بعد المراجعة القانونية.',
    bodyEn:
      'Recharge is manual in EGP and requires admin verification before wallet credit. Purchase receipts retain paid price/access terms. This draft does not set a refund entitlement, deadline or amount. Owner input required after legal review: eligibility, time limits, exceptions, request steps/contact channel, processing time and payment method.',
  },
];

interface PolicySection {
  heading: string;
  items: string[];
}

interface PublishedPolicy {
  title: string;
  updated: string;
  intro: string;
  sections: PolicySection[];
}

export function publishedPolicy(kind: string, ar: boolean): PublishedPolicy | null {
  if (kind === 'terms') {
    return ar
      ? {
          title: 'الشروط والأحكام',
          updated: '17 ديسمبر 2026',
          intro:
            'مرحبًا بك في منصة FAYQ، وهي منصة تعليمية إلكترونية تعمل عبر الإنترنت في جمهورية مصر العربية وتقدّم دورات برمجة مسجّلة لطلاب المرحلة الثانوية (دون وجود مقر لاستقبال الزوار على أرض الواقع). باستخدامك للمنصة أو إنشائك لحساب أو إتمامك لأي عملية شراء، فإنك توافق على الالتزام بهذه الشروط والأحكام:',
          sections: [
            {
              heading: '1. نطاق الخدمة',
              items: [
                'توفّر منصة FAYQ دورات وباقات برمجة مسجّلة فقط (لا تشمل حصصًا مباشرة)، باللغتين العربية والإنجليزية.',
                'يتطلب الوصول إلى الدروس المدفوعة إنشاء حساب طالب نشط وامتلاك اشتراك سارٍ في الدورة أو الباقة.',
              ],
            },
            {
              heading: '2. الأهلية وموافقة ولي الأمر',
              items: [
                'المنصة موجهة لطلاب المرحلة الثانوية؛ وباستخدام الطالب للمنصة أو إتمامه لعمليات دفع، يُقر بأن ذلك يتم بعلم وموافقة ولي الأمر عند اللزوم قانونًا.',
                'يلتزم المستخدم بتقديم بيانات صحيحة ومحدّثة عند التسجيل (البريد الإلكتروني ورقم الهاتف).',
              ],
            },
            {
              heading: '3. الأسعار والدفع ومدة الاشتراك',
              items: [
                'تُعرض جميع الأسعار بوضوح بالجنيه المصري (EGP) قبل تأكيد الشراء.',
                'يتم السداد عبر بوابات الدفع الإلكتروني المرخصة داخل مصر و/أو شحن المحفظة اليدوي بعد مراجعة الإدارة.',
                'يُحدَّد نوع ومدة الوصول بوضوح في صفحة كل عرض (مدة محددة بالأيام أو حتى نهاية الترم أو العام الدراسي)، ويتوقف الوصول تلقائيًا بانتهاء المدة دون تجديد تلقائي.',
              ],
            },
            {
              heading: '4. استخدام الحساب وحماية المحتوى',
              items: [
                'الحساب شخصي ومخصص لاستخدام طالب واحد فقط؛ يُحظر مشاركة بيانات الدخول أو بيع الحساب أو تأجيره.',
                'جميع الفيديوهات والشروحات والمواد التعليمية والأسئلة محمية بحقوق الملكية الفكرية وبأنظمة حماية المحتوى (DRM)، ويُحظر تنزيلها أو تسجيل الشاشة أو إعادة نشرها بأي وسيلة.',
                'تحتفظ المنصة بحق إيقاف أو إنهاء الحساب فورًا ودون استرداد في حال ثبوت أي مخالفة لحقوق الملكية الفكرية أو إساءة استخدام.',
              ],
            },
            {
              heading: '5. الاستبدال والاسترجاع',
              items: [
                'تخضع جميع طلبات الاستبدال والاسترجاع لسياسة الاستبدال والاسترجاع المنشورة على المنصة.',
              ],
            },
            {
              heading: '6. القانون المختص والتواصل',
              items: [
                'تخضع هذه الشروط وتُفسَّر وفقًا لقوانين جمهورية مصر العربية، وتختص المحاكم المصرية بنظر أي نزاع ينشأ عنها.',
                'للتواصل الرسمي أو الشكاوى، يُرجى استخدام البريد الإلكتروني ورقم الهاتف الموضحين في صفحة المساعدة والدعم.',
              ],
            },
          ],
        }
      : {
          title: 'Terms & Conditions',
          updated: 'December 17, 2026',
          intro:
            'Welcome to FAYQ, an online educational platform operating in Egypt that offers recorded programming courses for secondary-school students (online-only platform with no physical walk-in office). By accessing the platform, creating an account, or completing a purchase, you agree to these Terms & Conditions:',
          sections: [
            {
              heading: '1. Scope of Service',
              items: [
                'FAYQ provides recorded programming courses and packages only (no live classes), available in Arabic and English.',
                'Accessing paid lessons requires an active student account and a valid subscription to the relevant course or package.',
              ],
            },
            {
              heading: '2. Eligibility & Parental Consent',
              items: [
                'FAYQ is designed for secondary-school students. Where required by law, students under the legal age of majority must use the platform and complete purchases with the knowledge and consent of a parent or legal guardian.',
                'You agree to provide accurate registration details (email address and mobile phone number).',
              ],
            },
            {
              heading: '3. Pricing, Payments & Access Duration',
              items: [
                'All prices are clearly displayed in Egyptian Pounds (EGP) before purchase confirmation.',
                'Payments are accepted via licensed Egyptian online payment gateways and/or admin-verified manual wallet recharges.',
                'Each offer clearly states its access terms (fixed number of days, term/year deadline, or offer-specific access). Access stops automatically upon expiry with no automatic recurring billing.',
              ],
            },
            {
              heading: '4. Account Use & Intellectual Property',
              items: [
                'Each account is strictly personal to one student. Sharing login credentials, reselling, or transferring accounts is prohibited.',
                'All videos, course materials, and assessments are protected by intellectual property laws and DRM. Downloading, screen-recording, copying, or redistributing any content is strictly prohibited.',
                'FAYQ reserves the right to suspend or terminate any account immediately and without refund in case of copyright infringement or misuse.',
              ],
            },
            {
              heading: '5. Exchanges & Refunds',
              items: [
                'All exchange and refund requests are governed by our published Return & Refund Policy.',
              ],
            },
            {
              heading: '6. Governing Law & Contact',
              items: [
                'These Terms are governed by the laws of the Arab Republic of Egypt, and Egyptian courts have jurisdiction over any disputes.',
                'For official inquiries or complaints, please use the email and phone number listed on our Help & Support page.',
              ],
            },
          ],
        };
  }
  if (kind === 'refunds') {
    return ar
      ? {
          title: 'سياسة الاستبدال والاسترجاع',
          updated: '17 ديسمبر 2026',
          intro:
            'تُقدّم منصة FAYQ (منصة تعليمية إلكترونية تعمل عبر الإنترنت في جمهورية مصر العربية دون مقر لاستقبال الزوار) محتوى تعليميًا رقميًا مسجّلًا يُتاح داخل حساب الطالب فور تأكيد الشراء. وتوضّح هذه السياسة شروط الاستبدال والاسترجاع وفقًا لطبيعة المحتوى الرقمي وأحكام قانون حماية المستهلك المصري:',
          sections: [
            {
              heading: '1. شروط استحقاق الاسترجاع',
              items: [
                'يحق للطالب أو ولي الأمر طلب استرجاع كامل المبلغ المدفوع خلال 14 يومًا من تاريخ الشراء إذا لم يبدأ الطالب تشغيل أو مشاهدة أي درس مسجّل داخل الدورة أو الباقة المشتراة.',
                'في حالة الخصم المكرر أو الخطأ التقني في الدفع لنفس الطلب، يُرد المبلغ الزائد بالكامل.',
                'في حالة تعذّر الوصول الفني المؤكد من جانب المنصة وعدم حلّه خلال 3 أيام عمل من الإبلاغ عنه.',
              ],
            },
            {
              heading: '2. الحالات غير القابلة للاسترجاع',
              items: [
                'بعد بدء تشغيل أو مشاهدة أي جزء من الدروس المسجّلة في الدورة أو الباقة، نظرًا لطبيعة المحتوى الرقمي.',
                'بعد انتهاء مدة الاشتراك أو الموعد النهائي المحدد للعرض أو الباقة.',
                'في حالة إيقاف الحساب نتيجة مخالفة الشروط والأحكام (مثل مشاركة الحساب أو محاولة نسخ أو تسجيل الفيديوهات المحمية).',
              ],
            },
            {
              heading: '3. سياسة الاستبدال',
              items: [
                'يمكن طلب استبدال دورة أو باقة بأخرى مساوية لها في القيمة (أو سداد الفرق إن وُجد) خلال 7 أيام من تاريخ الشراء، بشرط عدم بدء مشاهدة أي درس من الدورة أو الباقة الأصلية.',
                'لا يجوز نقل الاشتراك من حساب طالب إلى حساب طالب آخر.',
              ],
            },
            {
              heading: '4. طريقة تقديم الطلب ومدة الاسترداد',
              items: [
                'لتقديم طلب استبدال أو استرجاع، تواصل مع فريق الدعم عبر البريد الإلكتروني أو رقم الهاتف في صفحة المساعدة والدعم مع إرفاق الاسم وبيانات الحساب وإيصال الدفع وسبب الطلب.',
                'تتم مراجعة الطلب والرد خلال 3 أيام عمل.',
                'في حالة الموافقة، يُرد المبلغ بالجنيه المصري خلال 7 إلى 14 يوم عمل إلى نفس وسيلة الدفع الأصلية.',
              ],
            },
          ],
        }
      : {
          title: 'Return & Refund Policy',
          updated: 'December 17, 2026',
          intro:
            'FAYQ (an online educational platform operating in Egypt with no physical walk-in office) delivers recorded digital courses inside the student account immediately upon purchase. This policy sets out our exchange and refund terms in line with the nature of digital content and the Egyptian Consumer Protection Law:',
          sections: [
            {
              heading: '1. Refund Eligibility',
              items: [
                'A student or parent/guardian may request a full refund within 14 days of purchase if no recorded lesson in the purchased course or package has been played or watched.',
                'Duplicate charges or verified billing errors for the same order are refunded in full.',
                'Confirmed platform-side technical failures that prevent access and remain unresolved within 3 business days of being reported.',
              ],
            },
            {
              heading: '2. Non-Refundable Cases',
              items: [
                'Once playback or viewing of any recorded lesson in the course or package has started, due to the nature of digital content.',
                'After the subscription duration or fixed access deadline has expired.',
                'If the account is suspended or terminated for violating our Terms & Conditions (such as account sharing or attempting to copy/record protected videos).',
              ],
            },
            {
              heading: '3. Exchange Policy',
              items: [
                'You may request an exchange to another course or package of equal value (or pay any price difference) within 7 days of purchase, provided no recorded lesson in the original course or package has been watched.',
                'Subscriptions cannot be transferred between different student accounts.',
              ],
            },
            {
              heading: '4. How to Request a Refund & Processing Time',
              items: [
                'Contact support using the official email or phone number on our Help & Support page with your name, registered account details, payment receipt, and reason for the request.',
                'Requests are reviewed within 3 business days.',
                'Approved refunds are issued in EGP within 7 to 14 business days back to the original payment method.',
              ],
            },
          ],
        };
  }
  if (kind === 'privacy') {
    return ar
      ? {
          title: 'سياسة الخصوصية',
          updated: '17 ديسمبر 2026',
          intro:
            'تلتزم منصة FAYQ (منصة تعليمية إلكترونية تعمل عبر الإنترنت في جمهورية مصر العربية دون مقر لاستقبال الزوار) بحماية خصوصية الطلاب وأولياء الأمور. توضّح هذه السياسة البيانات التي نجمعها وكيفية استخدامها وحمايتها:',
          sections: [
            {
              heading: '1. البيانات التي نجمعها',
              items: [
                'بيانات الحساب: الاسم، البريد الإلكتروني، رقم الهاتف المحمول، والبيانات الدراسية التي يختار الطالب إضافتها في ملفه.',
                'بيانات الدفع والاشتراكات: سجلات الشحن والشراء والاشتراكات، وإيصالات التحويل اليدوي إن وُجدت. لا نقوم بتخزين أرقام البطاقات البنكية على خوادمنا؛ وتتم معالجة المدفوعات الإلكترونية عبر بوابات دفع مرخّصة.',
                'بيانات التعلّم: الدورات المشترك بها، تقدّم مشاهدة الدروس، إجابات التقييمات والاختبارات، والإشعارات داخل المنصة.',
                'بيانات تقنية وأمنية: بيانات الجلسات لحماية الحساب، ومعرّفات تقنية لازمة لتشغيل وحماية الفيديوهات عبر نظام حماية المحتوى (DRM).',
              ],
            },
            {
              heading: '2. كيف نستخدم بياناتك',
              items: [
                'تقديم الدورات المسجّلة، ومتابعة تقدّم الطالب، وتفعيل الاشتراكات والتحقّق من صلاحيتها.',
                'مراجعة عمليات الدفع وشحن المحفظة، وإرسال رسائل استعادة كلمة المرور والتنبيهات المهمة.',
                'حماية المنصة والمحتوى من مشاركة الحسابات أو الاستخدام غير المصرّح به، وتقديم الدعم الفني.',
              ],
            },
            {
              heading: '3. ملفات تعريف الارتباط (Cookies) وتخزين المتصفح',
              items: [
                'تُحفظ بيانات جلسة تسجيل الدخول حصريًا داخل ملفات تعريف ارتباط آمنة (HttpOnly Cookies) ولا تُحفظ في التخزين المحلي للمتصفح (Local Storage).',
                'يُستخدم تخزين المتصفح فقط لحفظ التفضيلات غير الحساسة مثل اللغة المختارة والمظهر (الوضع الداكن أو الفاتح).',
              ],
            },
            {
              heading: '4. مشاركة البيانات ومزوّدو الخدمة',
              items: [
                'لا نبيع أو نؤجّر بيانات الطلاب لأي طرف ثالث.',
                'تُعالج البيانات فقط عبر مزوّدي البنية التحتية الأساسيين اللازمين لتشغيل المنصة (الاستضافة السحابية وتخزين الملفات، خدمة إرسال البريد الإلكتروني لاستعادة كلمة المرور، خدمة حماية الفيديو المستقلة DRM، وبوابات الدفع المرخّصة عند الدفع الإلكتروني).',
              ],
            },
            {
              heading: '5. خصوصية الطلاب دون سن الرشد',
              items: [
                'المنصة موجّهة لطلاب المرحلة الثانوية؛ ويُشترط استخدام المنصة وإتمام عمليات الدفع بعلم وموافقة ولي الأمر عند اللزوم وفقًا للقانون المصري.',
              ],
            },
            {
              heading: '6. حماية البيانات والاحتفاظ بها وحقوقك',
              items: [
                'تُحفظ كلمات المرور بصورة مشفّرة، وتُحذف ملفات إيصالات التحويل اليدوي تلقائيًا بعد 180 يومًا من مراجعتها مع الاحتفاظ بسجلات التدقيق الأساسية فقط.',
                'يحق لك أو لولي أمرك طلب تحديث بيانات الحساب أو حذفها أو الاستفسار عن أي أمر يتعلق بالخصوصية عبر التواصل معنا من خلال صفحة المساعدة والدعم.',
              ],
            },
          ],
        }
      : {
          title: 'Privacy Policy',
          updated: 'December 17, 2026',
          intro:
            'FAYQ (an online educational platform operating in Egypt with no physical walk-in office) is committed to protecting the privacy of students and parents. This policy explains what data we collect, how we use it, and how we protect it:',
          sections: [
            {
              heading: '1. Data We Collect',
              items: [
                'Account details: display name, email address, mobile phone number, and any academic profile information you choose to provide.',
                'Payment & subscription records: wallet top-up requests, purchase receipts, subscription records, and manual transfer proofs when uploaded. We never store bank card numbers on our servers; online payments are processed by licensed payment gateways.',
                'Learning activity: enrolled courses, lesson viewing progress, quiz/assessment submissions, and in-app notifications.',
                'Technical & security data: session records to keep accounts secure and technical playback identifiers required for DRM video protection.',
              ],
            },
            {
              heading: '2. How We Use Your Data',
              items: [
                'Delivering recorded courses, tracking student progress, and managing active course/package access.',
                'Verifying payments and wallet top-ups, and sending password-recovery emails and essential account notices.',
                'Preventing unauthorized account sharing or content piracy, and providing customer support.',
              ],
            },
            {
              heading: '3. Cookies & Browser Storage',
              items: [
                'Authentication and session tokens are stored strictly in secure HttpOnly cookies and never in browser local storage.',
                'Browser storage is used only for non-sensitive preferences such as selected language and light/dark theme.',
              ],
            },
            {
              heading: '4. Data Sharing & Service Providers',
              items: [
                'We never sell or rent student personal data to third parties.',
                'Data is processed only by essential infrastructure providers needed to operate the platform (cloud hosting and storage, email delivery for password recovery, our independent external video DRM service, and licensed Egyptian payment gateways when you pay online).',
              ],
            },
            {
              heading: '5. Students Under 18 (Minors)',
              items: [
                'FAYQ serves secondary-school students. Where required by Egyptian law, account registration and paid purchases by minors require the awareness and consent of a parent or legal guardian.',
              ],
            },
            {
              heading: '6. Security, Retention & Your Rights',
              items: [
                'Passwords are stored securely using cryptographic hashing, and manual transfer proof files are automatically deleted 180 days after review while retaining minimal audit records.',
                'You or your parent/guardian may contact us via the Help & Support page to request updating or deleting your account data or to ask any privacy-related question.',
              ],
            },
          ],
        };
  }
  return null;
}

export function PolicyPage({ kind, review = false }: { kind: string; review?: boolean }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { user } = useAuth();
  const policyMeta = policyDrafts.find((p) => p.key === kind);
  const siblings = policyDrafts.filter((p) => p.key !== kind);
  const published = !review ? publishedPolicy(kind, ar) : null;

  const scopedHeading =
    kind === 'terms'
      ? ar
        ? 'شروط الاستخدام غير معتمدة بعد'
        : 'Terms of use not yet finalized'
      : kind === 'privacy'
        ? ar
          ? 'سياسة الخصوصية غير معتمدة بعد'
          : 'Privacy policy not yet finalized'
        : ar
          ? 'سياسة الاسترداد غير معتمدة بعد'
          : 'Refund policy not yet finalized';

  const scopedBody =
    kind === 'terms'
      ? ar
        ? 'لم يعتمد المالك شروط الاستخدام النهائية بعد، وليست أي بنود هنا نافذة حاليًا. سيظهر النص المعتمد هنا فور مراجعة المالك واعتماده.'
        : 'The owner has not yet adopted the final terms of use, and no terms on this page are in effect yet. Approved text will appear here once finalized.'
      : kind === 'privacy'
        ? ar
          ? 'لم يعتمد المالك سياسة الخصوصية النهائية بعد، وليست أي بنود هنا نافذة حاليًا. ستظهر السياسة المعتمدة هنا فور مراجعة المالك واعتمادها.'
          : 'The owner has not yet adopted the final privacy policy, and no privacy terms on this page are in effect yet. The approved policy will appear here once finalized.'
        : ar
          ? 'لم يعتمد المالك سياسة الاسترداد بعد، ولا تُنشئ هذه الصفحة أي حق أو مهلة للاسترداد. للاستفسار عن عملية دفع محددة، تواصل مع فريق الدعم مع إرفاق تفاصيل الطلب.'
          : 'The owner has not yet adopted a refund policy, and this page does not establish refund entitlements. For questions about a specific payment, contact Help and support with your order details.';

  return (
    <Container>
      <main
        id="main"
        className={
          review
            ? 'max-w-[68ch] space-y-5 py-10 text-start'
            : 'mx-auto flex max-w-[720px] flex-col justify-center space-y-6 py-10 text-start md:min-h-[58vh] md:py-14'
        }
      >
        <h1 className="page-title text-ink">
          {review
            ? ar
              ? 'مراجعة مسودات السياسات'
              : 'Policy draft review'
            : published?.title ?? policyMeta?.[ar ? 'ar' : 'en'] ?? (ar ? 'السياسات' : 'Policies')}
        </h1>
        {review && user?.role !== 'ADMIN' ? (
          <Notice kind="error" inline>
            <p>
              {ar
                ? 'للإدارة فقط. هذه الصفحة متاحة لحسابات الإدارة فقط.'
                : 'ADMIN only. This page is available to ADMIN accounts only.'}
            </p>
            <a
              href="#/dashboard"
              className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 font-bold underline underline-offset-4"
            >
              <IconArrowStart size={16} />
              <span>{ar ? 'العودة إلى حسابي' : 'Back to my account'}</span>
            </a>
          </Notice>
        ) : review ? (
          <>
            <Notice kind="pending" icon={<IconInfo size={14} />}>
              {ar
                ? 'لم يعتمد المالك السياسات بعد. هذه الصفحات ليست شروطًا نافذة ولا سياسة استرداد معتمدة.'
                : 'The owner has not adopted the policies yet. These pages are not effective terms or an approved refund policy.'}
            </Notice>
            {policyDrafts.map((p) => {
              const body = ar ? p.bodyAr : p.bodyEn;
              const marker = ar ? 'ما زال مطلوبًا من المالك' : 'Owner input required';
              const splitAt = body.indexOf(marker);
              const intro = splitAt >= 0 ? body.slice(0, splitAt).trim() : body;
              const ownerRaw =
                splitAt >= 0 ? body.slice(splitAt + marker.length).trim().replace(/^:/, '').trim() : '';
              const ownerItems =
                !ar && ownerRaw ? ownerRaw.charAt(0).toUpperCase() + ownerRaw.slice(1) : ownerRaw;
              const ownerList = ownerItems
                ? ownerItems
                    .replace(/\.$/, '')
                    .split(/،\s*|,\s+/)
                    .map((item) => item.trim())
                    .filter(Boolean)
                : [];
              return (
                <Card key={p.key} className="rounded-2xl !p-5 sm:!p-6">
                  <h2 className="text-xl font-bold text-ink">
                    {ar ? p.ar : p.en} — {ar ? 'مسودة للمراجعة' : 'Draft for review'}
                  </h2>
                  <p className="mt-3 max-w-[68ch] text-sm leading-relaxed text-muted sm:text-base">
                    {intro}
                  </p>
                  {ownerItems ? (
                    <div className="mt-4 rounded-control border border-border bg-field px-4 py-3">
                      <h3 className="text-sm font-bold text-ink">{marker}</h3>
                      {ownerList.length > 1 ? (
                        <ul className="mt-1.5 list-disc space-y-1 ps-5 text-sm leading-relaxed text-muted sm:text-base">
                          {ownerList.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1.5 text-sm leading-relaxed text-muted sm:text-base">{ownerItems}</p>
                      )}
                    </div>
                  ) : null}
                </Card>
              );
            })}
            <a
              href={publicHref('#/support', lang)}
              className="inline-flex min-h-[44px] items-center gap-1.5 font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
            >
              <span>{ar ? 'المساعدة والدعم' : 'Help and support'}</span>
              <IconArrowEnd size={16} />
            </a>
          </>
        ) : published ? (
          <Card elevated className="space-y-6 rounded-2xl !p-6 sm:!p-8">
            <div className="space-y-2 border-b border-border pb-4">
              <p className="text-xs font-semibold text-muted">
                {ar ? `آخر تحديث: ${published.updated}` : `Last updated: ${published.updated}`}
              </p>
              <p className="text-sm leading-relaxed text-ink/90 sm:text-base">{published.intro}</p>
            </div>
            <div className="space-y-5">
              {published.sections.map((section) => (
                <section key={section.heading} className="space-y-2">
                  <h2 className="text-base font-extrabold text-ink sm:text-lg">{section.heading}</h2>
                  <ul className="list-disc space-y-1.5 ps-5 text-sm leading-relaxed text-muted sm:text-base">
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
              <a
                href={publicHref('#/support', lang)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover"
              >
                <span>{ar ? 'المساعدة والدعم' : 'Help and support'}</span>
                <IconArrowEnd size={16} />
              </a>
              <div className="flex flex-wrap items-center gap-4 text-sm">
                {siblings.map((s) => (
                  <a
                    key={s.key}
                    href={publicHref(`#/${s.key}`, lang)}
                    className="inline-flex min-h-[44px] items-center font-bold text-muted underline underline-offset-4 transition-colors hover:text-primary-strong"
                  >
                    {ar ? s.ar : s.en}
                  </a>
                ))}
              </div>
            </div>
          </Card>
        ) : (
          <Card elevated className="space-y-5 rounded-2xl border-pending-fg/35 !p-6 sm:!p-7">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-pending-fg/40 bg-pending-bg text-pending-fg">
                <IconInfo size={18} />
              </span>
              <div className="space-y-2">
                <h2 className="text-lg font-extrabold text-pending-fg">{scopedHeading}</h2>
                <p className="text-base leading-relaxed text-ink/90">{scopedBody}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
              <a
                href={publicHref('#/support', lang)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover"
              >
                <span>{ar ? 'المساعدة والدعم' : 'Help and support'}</span>
                <IconArrowEnd size={16} />
              </a>
              <div className="flex flex-wrap items-center gap-4 text-sm">
                {siblings.map((s) => (
                  <a
                    key={s.key}
                    href={publicHref(`#/${s.key}`, lang)}
                    className="inline-flex min-h-[44px] items-center font-bold text-muted underline underline-offset-4 transition-colors hover:text-primary-strong"
                  >
                    {ar ? s.ar : s.en}
                  </a>
                ))}
              </div>
            </div>
          </Card>
        )}
      </main>
    </Container>
  );
}

export function NotFoundPage(): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  return (
    <Container>
      <main id="main" className="flex py-8 text-start md:min-h-[60vh] md:items-center md:py-14">
        <Card elevated className="mx-auto w-full max-w-[68ch] rounded-2xl !p-6 sm:!p-8">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-pending-fg/40 bg-pending-bg text-pending-fg">
              <IconInfo size={20} />
            </span>
            <h1 className="page-title text-ink">{ar ? 'الصفحة غير موجودة' : 'Page not found'}</h1>
          </div>
          <p className="my-4 max-w-[68ch] text-base leading-relaxed text-muted">
            {ar
              ? 'تحقّق من الرابط أو تصفّح الدورات المتاحة.'
              : 'Check the link or browse the available courses.'}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <a
              className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2.5 font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
              href={publicHref('#/courses', lang)}
            >
              <span>{ar ? 'تصفّح الدورات' : 'Browse courses'}</span>
              <IconArrowEnd size={17} />
            </a>
            <a
              className="inline-flex min-h-[44px] items-center text-sm font-bold text-muted underline underline-offset-4 transition-colors hover:text-primary-strong"
              href={publicHref('#/', lang)}
            >
              {ar ? 'الصفحة الرئيسية' : 'Home'}
            </a>
            <a
              className="inline-flex min-h-[44px] items-center text-sm font-bold text-muted underline underline-offset-4 transition-colors hover:text-primary-strong"
              href={publicHref('#/support', lang)}
            >
              {ar ? 'المساعدة والدعم' : 'Help & support'}
            </a>
          </div>
        </Card>
      </main>
    </Container>
  );
}
