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

export function PolicyPage({ kind, review = false }: { kind: string; review?: boolean }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { user } = useAuth();
  const policyMeta = policyDrafts.find((p) => p.key === kind);
  const siblings = policyDrafts.filter((p) => p.key !== kind);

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
            : policyMeta?.[ar ? 'ar' : 'en'] ?? (ar ? 'السياسات' : 'Policies')}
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
