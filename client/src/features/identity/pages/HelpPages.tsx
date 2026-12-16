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
          ? 'الإدارة بتراجع صورة الإيصال الأول قبل ما تنزّل الرصيد. بعد الموافقة تقدر تختار الكورس وتشترك فيه.'
          : 'An admin verifies your transfer before crediting the wallet. After approval, choose a course and purchase the appropriate offer.',
        href: '#/wallet',
        kind: 'wallet' as const,
      },
      {
        title: ar ? 'الدروس المقفلة' : 'Locked lessons',
        text: ar
          ? 'افتح التقييم المطلوب من قائمة الدروس وعدّيه عشان الدرس يفتح. لازم كمان اشتراكك يكون سارٍ والكورس منشور.'
          : 'Open the required assessment from the lesson outline and pass it. Playback needs active access and a published course.',
        href: '#/dashboard',
        kind: 'locked' as const,
      },
      {
        title: ar ? 'تشغيل الكود وإرسال الحل' : 'Run and Submit',
        text: ar
          ? 'زر «تشغيل» لتجربة الكود عندك، أما «إرسال الحل» فبيصحّح إجابتك رسميًا وتقدر تحاول تاني لو حبيت. والتدريب اليومي منفصل عن تقييمات الدروس.'
          : 'Run is a local experiment. Submit checks your answer officially; you can retry. Daily practice is separate from assessments.',
        href: '#/practice',
        kind: 'ide' as const,
      },
    ] satisfies { title: string; text: string; href: string; kind: TopicKind }[]
  ).filter((topic) => codingEnabled || topic.href !== '#/practice');

  return (
    <Container>
      <main id="main" className="mx-auto max-w-5xl py-8 text-start md:py-10">
        <div className="mb-6 max-w-[68ch]">
          <h1 className="page-title text-ink">{ar ? 'المساعدة والدعم' : 'Help and support'}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">
            {ar
              ? 'إجابات سريعة وطرق التواصل الرسمية عشان نساعدك في حسابك والشحن والدروس.'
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
              {ar ? 'نسيت كلمة المرور؟ اعمل كده:' : 'Forgot your password? Follow these steps:'}
            </p>
            <ol className="list-decimal space-y-1.5 ps-5">
              <li>
                {ar ? (
                  <>
                    اضغط{' '}
                    <a href="#/forgot-password" className="font-bold text-primary-strong underline underline-offset-4">
                      «نسيت كلمة المرور؟»
                    </a>{' '}
                    في صفحة تسجيل الدخول.
                  </>
                ) : (
                  <>
                    Tap{' '}
                    <a href="#/forgot-password" className="font-bold text-primary-strong underline underline-offset-4">
                      “Forgot your password?”
                    </a>{' '}
                    on the sign-in page.
                  </>
                )}
              </li>
              <li>
                {ar
                  ? 'اكتب الـ Gmail أو رقم الموبايل اللي سجّلت بيه.'
                  : 'Enter the Gmail or mobile number you signed up with.'}
              </li>
              <li>
                {ar
                  ? 'افتح الـ Gmail بتاعك، هتلاقي رسالة من FAYQ. اضغط على اللينك (اللينك شغال 30 دقيقة بس).'
                  : 'Open your Gmail inbox for an email from FAYQ and tap the link (valid for 30 minutes only).'}
              </li>
              <li>
                {ar
                  ? 'اكتب كلمة مرور جديدة واحفظها، وبعدين سجّل دخول.'
                  : 'Choose a new password, save it, and sign in with the new one.'}
              </li>
            </ol>
            <p>
              <strong className="text-ink">
                {ar ? 'مش قادر تفتح الـ Gmail بتاعك؟ ' : "Can't open your Gmail? "}
              </strong>
              {ar
                ? 'كلّم الدعم من رقم موبايلك المسجّل. هيسألوك كام سؤال علشان يتأكدوا إنك صاحب الحساب، ويدّوك كلمة مرور مؤقتة، وأول ما تدخل هنطلب منك تغيّرها.'
                : 'Contact support from your registered mobile number. They will ask a few quick questions to verify your identity and give you a temporary password that you will change on sign-in.'}
            </p>
            <p className="rounded-control border border-pending-fg/40 bg-pending-bg/50 px-3.5 py-2.5 text-xs font-semibold text-pending-fg sm:text-sm">
              {ar
                ? 'مهم: محدش من الدعم هيطلب منك كلمة المرور بتاعتك أبدًا. متبعتهاش لأي حد.'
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
                    ? 'ما قدرناش نحمّل بيانات التواصل دلوقتي. جرّب تاني.'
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
                  <dt className="text-xs font-bold text-muted">{ar ? 'رقم الموبايل' : 'Phone'}</dt>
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
              </dl>
            ) : (
              <Notice kind="info">
                {ar
                  ? 'لسه بيانات تواصل الدعم ما اتضافتش. أول ما الإدارة تضيفها هتظهر هنا على طول.'
                  : 'Support contact details are not configured yet. Once added by an admin, they will appear here.'}
              </Notice>
            )}
          </div>
        </Card>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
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
                className="inline-flex min-h-[44px] w-fit items-center gap-1.5 font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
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

export function PolicyPage({ kind, review = false }: { kind: string; review?: boolean }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { user } = useAuth();
  return (
    <Container>
      <main id="main" className="max-w-[68ch] space-y-5 py-10 text-start">
        <h1 className="page-title text-ink">
          {review
            ? ar
              ? 'مراجعة مسودات السياسات'
              : 'Policy draft review'
            : policyDrafts.find((p) => p.key === kind)?.[ar ? 'ar' : 'en'] ??
              (ar ? 'السياسات' : 'Policies')}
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
        ) : (
          <>
            <Notice kind="pending" icon={<IconInfo size={14} />}>
              {ar
                ? 'لم يعتمد المالك السياسات بعد. هذه الصفحات ليست شروطًا نافذة ولا سياسة استرداد معتمدة.'
                : 'The owner has not adopted the policies yet. These pages are not effective terms or an approved refund policy.'}
            </Notice>
            {review ? (
              policyDrafts.map((p) => {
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
              })
            ) : (
              <Card className="rounded-2xl !p-5 sm:!p-6">
                <p className="max-w-[68ch] text-base leading-relaxed text-muted">
                  {ar
                    ? 'سيظهر النص المعتمد هنا بعد مراجعة المالك واعتماده للسياسات.'
                    : 'Approved text will appear after owner review.'}
                </p>
              </Card>
            )}
            <a
              href={publicHref('#/support', lang)}
              className="inline-flex min-h-[44px] items-center gap-1.5 font-bold text-primary-strong underline underline-offset-4 hover:opacity-85"
            >
              <span>{ar ? 'المساعدة والدعم' : 'Help and support'}</span>
              <IconArrowEnd size={16} />
            </a>
          </>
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
      <main id="main" className="py-14 text-start">
        <Card elevated className="mx-auto max-w-[68ch] rounded-2xl !p-6 sm:!p-8">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-pending-fg/40 bg-pending-bg text-pending-fg">
              <IconInfo size={20} />
            </span>
            <h1 className="page-title text-ink">{ar ? 'الصفحة غير موجودة' : 'Page not found'}</h1>
          </div>
          <p className="my-4 max-w-[68ch] text-base leading-relaxed text-muted">
            {ar ? 'اتأكد من الرابط أو تصفّح الكورسات المتاحة.' : 'Check the link or browse the courses.'}
          </p>
          <a
            className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 py-2.5 font-bold text-primary-ink no-underline shadow-rest transition-colors hover:bg-primary-hover"
            href={publicHref('#/courses', lang)}
          >
            <span>{ar ? 'تصفّح الكورسات' : 'Browse courses'}</span>
            <IconArrowEnd size={17} />
          </a>
        </Card>
      </main>
    </Container>
  );
}
