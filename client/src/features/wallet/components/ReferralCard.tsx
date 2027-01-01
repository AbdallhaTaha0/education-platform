import { useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../../../auth';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { textInputClassName } from '../../../components/ui/Field';
import { IconCheck, IconCopy, IconShare } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useLang } from '../../../i18n';
import { Money } from './Money';

interface ReferralSummary {
  code: string;
  rewardPiastresEach: number;
  minPurchasePiastres: number;
  invitedCount: number;
  rewardedCount: number;
  earnedPiastres: number;
  claimed: { code: string; status: string; rewardPiastres: number } | null;
}

export function ReferralCard(): JSX.Element | null {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [data, setData] = useState<ReferralSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const [claimCode, setClaimCode] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimMessage, setClaimMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  async function load(): Promise<void> {
    try {
      const res = await apiFetch<{ data: ReferralSummary }>('/referrals/me');
      setData(res.data);
    } catch {
      setData(null);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  if (!data) return null;

  const shareText = ar
    ? `سجّل في منصة فائق (FAYQ) واستخدم كود الدعوة بتاعي (${data.code}) عشان تكسب 25 ج.م رصيد في محفظتك بعد أول شراء!`
    : `Join FAYQ and use my referral code (${data.code}) to earn 25 EGP wallet credit after your first purchase!`;

  async function handleCopy(): Promise<void> {
    if (!data) return;
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(data.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable.
    }
  }

  async function handleClaim(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!claimCode.trim() || claimBusy) return;
    setClaimBusy(true);
    setClaimMessage(null);
    try {
      await apiFetch('/referrals/claim', {
        method: 'POST',
        body: { code: claimCode.trim().toUpperCase() },
      });
      setClaimCode('');
      setClaimMessage({
        kind: 'success',
        text: ar
          ? 'تم تفعيل كود الدعوة! ستضاف المكافأة لمحفظتك تلقائياً بعد أول شراء مدفوع.'
          : 'Referral code applied! Credit will be added automatically after your first paid purchase.',
      });
      await load();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      const msg =
        code === 'SELF_REFERRAL'
          ? ar ? 'لا يمكنك استخدام كود الدعوة الخاص بك.' : 'You cannot use your own code.'
          : code === 'ALREADY_PURCHASED'
            ? ar ? 'كود الدعوة متاح فقط قبل أول عملية شراء.' : 'Referral codes apply only before your first purchase.'
            : code === 'REFERRAL_ALREADY_CLAIMED'
              ? ar ? 'لقد قمت بتفعيل كود دعوة من قبل.' : 'You already claimed a referral code.'
              : code === 'NOT_FOUND'
                ? ar ? 'كود الدعوة غير موجود.' : 'Referral code not found.'
                : ar ? 'تأكد من كتابة الكود بشكل صحيح.' : 'Please check the referral code format.';
      setClaimMessage({ kind: 'error', text: msg });
    } finally {
      setClaimBusy(false);
    }
  }

  return (
    <Card className="mt-6 rounded-2xl !p-5 text-start">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-extrabold text-ink">
            {ar ? 'ادعُ أصدقاءك واكسب رصيد' : 'Invite friends & earn credit'}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {ar ? (
              <>شارك كودك مع زمايلك؛ بعد أول شراء لكل صديق تحصل أنت وهو على <Money piastres={data.rewardPiastresEach} /> في المحفظة.</>
            ) : (
              <>Share your code with classmates; after each friend&apos;s first purchase, you both earn <Money piastres={data.rewardPiastresEach} />.</>
            )}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-interactive px-4 py-2 text-center">
          <p className="text-[11px] font-semibold text-muted">{ar ? 'كودك الشخصي' : 'Your code'}</p>
          <p dir="ltr" className="mt-0.5 font-mono text-lg font-extrabold tracking-wider text-primary-strong">
            {data.code}
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={handleCopy}>
          {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
          <span>{copied ? (ar ? 'تم النسخ' : 'Copied') : ar ? 'نسخ الكود' : 'Copy code'}</span>
        </Button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-sm font-bold text-ink transition hover:bg-interactive"
        >
          <IconShare size={15} />
          <span>{ar ? 'مشاركة واتساب' : 'Share on WhatsApp'}</span>
        </a>
        <div className="ms-auto flex items-center gap-4 text-xs font-bold text-muted">
          <span>{ar ? `الدعوات: ${data.invitedCount}` : `Invited: ${data.invitedCount}`}</span>
          <span>
            {ar ? 'المكافآت: ' : 'Earned: '}
            <span className="text-ink"><Money piastres={data.earnedPiastres} /></span>
          </span>
        </div>
      </div>

      {!data.claimed ? (
        <form onSubmit={handleClaim} className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
          <input
            type="text"
            value={claimCode}
            onChange={(e) => setClaimCode(e.target.value)}
            placeholder={ar ? 'عندك كود دعوة من صديق؟ (FAYQ-...)' : "Have a friend's code? (FAYQ-...)"}
            className={textInputClassName(false, 'max-w-xs flex-1 !py-2 text-sm uppercase')}
            dir="ltr"
          />
          <Button type="submit" size="sm" disabled={claimBusy || !claimCode.trim()}>
            {claimBusy ? (ar ? 'جاري التفعيل...' : 'Applying...') : ar ? 'تفعيل الكود' : 'Apply code'}
          </Button>
        </form>
      ) : (
        <p className="mt-4 border-t border-border/60 pt-3 text-xs font-semibold text-muted">
          {ar ? (
            <>
              تم ربط كود دعوة صديقك (<bdi dir="ltr" className="font-mono">{data.claimed.code}</bdi>) — الحالة:{' '}
              {data.claimed.status === 'REWARDED' ? 'تمت الإضافة' : 'بانتظار أول شراء'}.
            </>
          ) : (
            <>
              Linked friend code (<bdi dir="ltr" className="font-mono">{data.claimed.code}</bdi>) — Status:{' '}
              {data.claimed.status === 'REWARDED' ? 'Rewarded' : 'Pending first purchase'}.
            </>
          )}
        </p>
      )}
      {claimMessage ? (
        <div className="mt-3">
          <Notice kind={claimMessage.kind === 'error' ? 'error' : 'info'} inline>{claimMessage.text}</Notice>
        </div>
      ) : null}
    </Card>
  );
}
