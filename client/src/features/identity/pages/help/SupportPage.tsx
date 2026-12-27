import { usePublicData } from '../../../../seo/publicData';
import { publicHref } from '../../../../seo/paths';
import { apiFetch } from '../../../../auth';
import { useEffect, useState } from 'react';
import { Button } from '../../../../components/ui/Button';
import type { PublicContact } from '../SupportSettings';
import { useLang } from '../../../../i18n';
import { useCodingIde } from '../../../../features';
import { Card, Container } from '../../../../components/ui/Card';
import { IconArrowEnd, IconLock, IconShare, IconShield, IconSpark, IconWallet } from '../../../../components/ui/Icons';
import { Loading, Notice } from '../../../../components/ui/Notice';
import { SocialLinks } from '../../../../components/ui/SocialLinks';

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
        title: ar ? 'الدفع والاشتراك' : 'Payment and access',
        text: ar
          ? 'اشحن محفظتك بالجنيه المصري عبر إنستاباي (InstaPay) أو فودافون كاش (Vodafone Cash) ثم ارفع إيصال التحويل؛ بعد تأكيد الإدارة يُضاف الرصيد لتشترك في الدورة أو الباقة.'
          : 'Top up your EGP wallet via InstaPay or Vodafone Cash and submit your transfer receipt; once approved by administration, use your balance to enroll.',
        href: '#/courses',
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

        <Card className="mt-6 rounded-2xl !p-5 sm:!p-6">
          <h2 className="flex items-center gap-2.5 text-lg font-extrabold text-ink">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border bg-elevated text-primary-strong">
              <IconShare size={17} />
            </span>
            <span>{ar ? 'تابع FAYQ على منصات التواصل' : 'Follow FAYQ on social media'}</span>
          </h2>
          <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-muted">
            {ar
              ? 'شروحات سريعة، أخبار الدورات، ومحتوى تعليمي مستمر على قنواتنا الرسمية.'
              : 'Quick explanations, course announcements, and study tips across our official channels.'}
          </p>
          <SocialLinks variant="cards" className="mt-4" />
        </Card>
      </main>
    </Container>
  );
}
