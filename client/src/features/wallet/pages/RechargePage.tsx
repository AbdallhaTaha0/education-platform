import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import instaPayLogo from '../../../assets/payments/instapay.png';
import vodafoneLogo from '../../../assets/payments/vodafone.svg';
import { ApiError, useAuth } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { StatusBadge } from '../../../components/ui/Dialog';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { IconArrowStart, IconCheck, IconUpload, IconWallet } from '../../../components/ui/Icons';
import { Notice, Loading } from '../../../components/ui/Notice';
import { ProgressBar } from '../../../components/ui/ProgressBar';
import { RechargeInstructionsSkeleton } from '../../../components/ui/Skeletons';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { submitRecharge } from '../api/client';
import { newIdempotencyKey } from '../../../utils';
import { compressPhotoIfNeeded } from '../../../utils/compressImage';
import {
  isValidSenderPhone,
  normalizeArabicDigits,
  normalizeSenderPhone,
  parseEgpToPiastres,
} from '../../../utils/digits';
import { usePaymentInstructions } from '../hooks/useWallet';
import { Money } from '../components/Money';
import type { RechargeChannel } from '../types/models';
import { PaymentDetails } from '../components/PaymentDetails';

type RechargeFieldKey = 'amount' | 'transferDate' | 'senderName' | 'senderPhone';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? '');
      const comma = url.indexOf(',');
      if (comma < 0) reject(new Error('unreadable'));
      else resolve(url.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error('unreadable'));
    reader.readAsDataURL(file);
  });
}

const QUICK_AMOUNTS_EGP = [100, 200, 300, 500] as const;

function todayLocalIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function initialAmountFromHash(): string {
  try {
    const query = window.location.hash.split('?')[1] ?? '';
    const raw = normalizeArabicDigits(new URLSearchParams(query).get('amount') ?? '').trim();
    if (/^\d+(\.\d{1,2})?$/.test(raw) && Number(raw) > 0) return raw;
  } catch {
    /* ignore */
  }
  return '';
}

export function RechargePage({ go }: { go: (hash: string) => void }): JSX.Element {
  const { status, lastAuthCode } = useAuth();
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const { instructions, instructionsError, reload } = usePaymentInstructions();
  const [amount, setAmount] = useState(() => initialAmountFromHash());
  const [channel, setChannel] = useState<RechargeChannel | ''>('');
  const [reference, setReference] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const [transferDate, setTransferDate] = useState(() => todayLocalIsoDate());
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RechargeFieldKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [uploadStage, setUploadStage] = useState<'idle' | 'compressing' | 'encoding' | 'uploading'>('idle');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const keyRef = useRef<string | null>(null);
  const pickGenRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);
  const channelRefs = useRef<Map<RechargeChannel, HTMLButtonElement>>(new Map());

  useUnsavedChanges(
    doneId === null && Boolean(reference || senderName || senderPhone || file),
    ar
      ? 'لديك بيانات طلب شحن غير مُرسَلة. هل تريد المغادرة وفقدان البيانات؟'
      : 'You have unsent recharge details. Leave and discard them?',
  );

  useEffect(() => {
    keyRef.current = null;
  }, [amount, channel, reference, senderName, senderPhone, transferDate, file]);

  useEffect(() => {
    if (channel === '' && instructions && instructions.length > 0) {
      setChannel(instructions[0].channel);
    }
  }, [channel, instructions]);

  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const piastres = useMemo(() => parseEgpToPiastres(amount), [amount]);
  const channelOptions = useMemo(() => (instructions ?? []).map((c) => c.channel), [instructions]);
  const receiving =
    instructions?.find((c) => c.channel === channel) ??
    (instructions?.length === 1 ? instructions[0] : undefined);

  function channelLabel(c: RechargeChannel): string {
    return c === 'INSTAPAY'
      ? t.channelInstapay
      : c === 'BANK_TRANSFER'
        ? t.channelBank
        : t.channelMobile;
  }

  function clearFieldError(key: RechargeFieldKey): void {
    setErrorCode(null);
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (submittingRef.current || busy || compressing || !channelOptions.length) return;
    setErrorCode(null);

    const nextFieldErrors: Partial<Record<RechargeFieldKey, string>> = {};
    if (piastres === null || piastres <= 0) {
      nextFieldErrors.amount = ar
        ? 'أدخل مبلغًا صحيحًا بالجنيه المصري، مثل 200 أو 250.50.'
        : 'Enter a valid EGP amount, like 200 or 250.50';
    }
    if (!transferDate.trim()) {
      nextFieldErrors.transferDate = ar ? 'يرجى اختيار تاريخ التحويل.' : 'Select the transfer date.';
    }
    if (!senderName.trim()) {
      nextFieldErrors.senderName = ar
        ? 'أدخل اسم صاحب الحساب المُحوَّل منه.'
        : 'Enter the name on the sending account.';
    }
    if (!isValidSenderPhone(senderPhone)) {
      nextFieldErrors.senderPhone = ar
        ? 'أدخل رقم هاتف صحيحًا، مثل +201012345678 أو 01012345678.'
        : 'Enter a valid phone number, like +201012345678 or 01012345678.';
    }

    let nextFileError: string | null = null;
    if (file === null) {
      nextFileError = t.proofRequired;
    } else if (file.size > 5 * 1024 * 1024) {
      nextFileError = t.proofTooLarge;
    }

    if (Object.keys(nextFieldErrors).length > 0 || nextFileError !== null || channel === '') {
      setFieldErrors(nextFieldErrors);
      setFileError(nextFileError);
      const firstId = nextFieldErrors.amount
        ? 'rch-amount'
        : nextFieldErrors.transferDate
          ? 'rch-date'
          : nextFieldErrors.senderName
            ? 'rch-sender'
            : nextFieldErrors.senderPhone
              ? 'rch-phone'
              : nextFileError
                ? 'rch-proof'
                : null;
      if (firstId) document.getElementById(firstId)?.focus();
      if (channel === '') setErrorCode('VALIDATION_ERROR');
      return;
    }
    if (piastres === null || file === null) return;
    submittingRef.current = true;
    setBusy(true);
    setUploadStage('encoding');
    try {
      const proofBase64 = await fileToBase64(file).catch(() => {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Unreadable proof file.');
      });
      if (keyRef.current === null) {
        keyRef.current = newIdempotencyKey();
      }
      setUploadStage('uploading');
      const created = await submitRecharge({
        amountPiastres: piastres,
        channel,
        reference,
        senderName,
        senderPhone: normalizeSenderPhone(senderPhone),
        transferDate,
        proofFilename: file.name,
        proofMime: file.type || 'application/octet-stream',
        proofBase64,
        idempotencyKey: keyRef.current,
      });
      setDoneId(created.id);
    } catch (err) {
      setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      submittingRef.current = false;
      setBusy(false);
      setUploadStage('idle');
    }
  }

  if (status === 'loading') {
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <Loading text={t.loading} />
          </Container>
        </section>
      </main>
    );
  }

  if (status === 'anonymous') {
    const returnTo =
      typeof window !== 'undefined' && window.location.hash
        ? window.location.hash
        : '#/wallet/recharge';
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <Card elevated className="mx-auto max-w-[560px] rounded-2xl !p-6 text-start">
              <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">{t.rechargeTitle}</h1>
              <div className="mt-4">
                <Notice kind="info">
                  {lastAuthCode === 'SESSION_EXPIRED' ? t.sessionExpiredNotice : t.needLogin}
                </Notice>
                <FormActions className="mt-3">
                  <Button
                    variant="primary"
                    onClick={() =>
                      go(loginHashWithReturn(returnTo, lastAuthCode === 'SESSION_EXPIRED'))
                    }
                  >
                    {t.navLogin}
                  </Button>
                </FormActions>
              </div>
            </Card>
          </Container>
        </section>
      </main>
    );
  }

  if (doneId !== null) {
    const returnHash = (() => {
      try {
        const saved = window.sessionStorage.getItem('fayq_return_purchase_hash');
        return saved && (saved.startsWith('#/purchase/') || saved.startsWith('#/package/'))
          ? saved
          : null;
      } catch {
        return null;
      }
    })();
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <Card
              tone="elevated"
              elevated
              className="mx-auto max-w-[640px] rounded-2xl border-border-strong !p-6 text-start"
            >
              <StatusBadge
                text={ar ? 'قيد مراجعة الإدارة' : 'Pending admin review'}
                tone="pending"
              />
              <h1 className="mt-3 text-2xl font-extrabold text-ink">{t.rechargeSubmitted}</h1>
              <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-muted sm:text-base">
                {t.rechargeSubmittedBody}
              </p>
              <dl className="mt-4 grid gap-2.5 rounded-xl border border-border bg-surface p-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-semibold text-muted">{ar ? 'رقم الطلب' : 'Request ID'}</dt>
                  <dd className="mt-0.5 font-mono font-bold text-ink">
                    <bdi dir="ltr">#{doneId.slice(0, 8).toUpperCase()}</bdi>
                  </dd>
                </div>
                {piastres !== null ? (
                  <div>
                    <dt className="text-xs font-semibold text-muted">{ar ? 'المبلغ المرسل' : 'Submitted amount'}</dt>
                    <dd className="mt-0.5 font-extrabold tabular-nums text-primary-strong">
                      <Money piastres={piastres} />
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-xs font-semibold text-muted">{ar ? 'الوقت المتوقع' : 'Expected review'}</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {ar ? 'خلال ساعات العمل اليوم' : 'Same day during support hours'}
                  </dd>
                </div>
              </dl>
              <FormActions>
                {returnHash ? (
                  <a
                    href={returnHash}
                    data-testid="recharge-return-to-checkout"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-primary px-5 py-2.5 text-sm font-bold text-primary-ink no-underline transition-colors hover:bg-primary-hover active:bg-primary-pressed"
                  >
                    {ar ? 'العودة لإتمام الاشتراك' : 'Return to checkout'}
                  </a>
                ) : null}
                <Button
                  variant={returnHash ? 'secondary' : 'primary'}
                  onClick={() => go('#/wallet')}
                >
                  {t.backToWallet}
                </Button>
                <Button variant="secondary" onClick={() => go('#/support')}>
                  {ar ? 'تواصل مع الدعم' : 'Contact support'}
                </Button>
              </FormActions>
            </Card>
          </Container>
        </section>
      </main>
    );
  }

  const channelGridClass =
    channelOptions.length >= 3
      ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-3'
      : channelOptions.length === 2
        ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2'
        : 'grid grid-cols-1 gap-2.5';

  return (
    <main id="main">
      <section className="py-5 text-start md:py-7">
        <Container>
          <div className="mx-auto max-w-3xl space-y-5">
            {/* Compact Header + Back Link + Info Strip */}
            <div className="space-y-3">
              <div>
                <a
                  href="#/wallet"
                  onClick={(e) => {
                    e.preventDefault();
                    go('#/wallet');
                  }}
                  className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-primary-strong no-underline hover:underline"
                >
                  <IconArrowStart size={15} />
                  <span>{t.backToWallet}</span>
                </a>
                <h1 className="page-title text-ink">{t.rechargeTitle}</h1>
              </div>

              {instructions === null || channelOptions.length > 0 ? (
                <Notice kind="info" inline>
                  {t.rechargeNoAutoCredit}
                </Notice>
              ) : null}
            </div>

            {instructions === null ? (
              instructionsError ? (
                <div className="space-y-2">
                  <Notice kind="error">
                    {ar
                      ? 'تعذّر تحميل طرق التحويل. يرجى المحاولة مرة أخرى.'
                      : 'Could not load transfer methods. Please retry.'}
                  </Notice>
                  <Button variant="secondary" onClick={() => void reload()}>
                    {t.retry}
                  </Button>
                </div>
              ) : (
                <RechargeInstructionsSkeleton label={t.loading} />
              )
            ) : !channelOptions.length ? (
              <Card elevated className="rounded-2xl border-border-strong !p-6">
                <Notice kind="info">
                  {ar
                    ? 'الشحن غير متاح حاليًا لعدم تفعيل طرق التحويل. يرجى التواصل مع فريق الدعم للمساعدة.'
                    : 'Recharge is temporarily unavailable because no transfer methods are configured. Contact support for assistance.'}
                </Notice>
                <FormActions className="mt-4">
                  <Button variant="primary" onClick={() => go('#/support')}>
                    {ar ? 'تواصل مع الدعم' : 'Contact support'}
                  </Button>
                  <Button variant="secondary" onClick={() => go('#/wallet')}>
                    {t.backToWallet}
                  </Button>
                </FormActions>
              </Card>
            ) : null}

            {errorCode !== null ? <Notice kind="error">{localizeCode(t, errorCode)}</Notice> : null}

            {/* Unified Single-Column Flow Card — only shown when transfer channels are available */}
            {instructions === null || channelOptions.length > 0 ? (
            <Card elevated className="form-card min-w-0 rounded-2xl !p-5 sm:!p-6">
              <form onSubmit={(e) => void onSubmit(e)} noValidate>
                <fieldset disabled={busy || !channelOptions.length} className="space-y-6">
                  {/* Step 1: Choose Method & Transfer Funds */}
                  <section className="space-y-4">
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
                        1
                      </span>
                      <div>
                        <h2 className="text-base font-extrabold text-ink">
                          {ar ? 'اختر طريقة التحويل وحوّل المبلغ' : 'Choose transfer method & send funds'}
                        </h2>
                        <p className="mt-0.5 text-xs text-muted">
                          {ar
                            ? 'اختر وسيلة التحويل المناسبة، ثم انسخ الرقم أو العنوان الظاهر أدناه.'
                            : 'Pick how you will transfer and copy the receiving details below.'}
                        </p>
                      </div>
                    </div>

                    {channelOptions.length > 0 ? (
                      <div
                        className={channelGridClass}
                        role="radiogroup"
                        aria-label={t.fieldChannel}
                        id="rch-channel"
                      >
                        {channelOptions.map((c, idx) => {
                          const selected = channel === c;
                          const focusedIndex = Math.max(0, channelOptions.indexOf(channel as RechargeChannel));
                          return (
                            <button
                              key={c}
                              ref={(el) => {
                                if (el) channelRefs.current.set(c, el);
                                else channelRefs.current.delete(c);
                              }}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              tabIndex={idx === focusedIndex ? 0 : -1}
                              data-testid={`recharge-channel-${c.toLowerCase()}`}
                              onClick={() => setChannel(c)}
                              onKeyDown={(e) => {
                                let nextIdx: number | null = null;
                                if (e.key === 'ArrowDown') {
                                  nextIdx = (idx + 1) % channelOptions.length;
                                } else if (e.key === 'ArrowUp') {
                                  nextIdx = (idx - 1 + channelOptions.length) % channelOptions.length;
                                } else if (e.key === 'ArrowRight') {
                                  nextIdx = (idx + (ar ? -1 : 1) + channelOptions.length) % channelOptions.length;
                                } else if (e.key === 'ArrowLeft') {
                                  nextIdx = (idx + (ar ? 1 : -1) + channelOptions.length) % channelOptions.length;
                                } else if (e.key === 'Home') {
                                  nextIdx = 0;
                                } else if (e.key === 'End') {
                                  nextIdx = channelOptions.length - 1;
                                }
                                if (nextIdx === null) return;
                                e.preventDefault();
                                const nextChannel = channelOptions[nextIdx];
                                if (!nextChannel) return;
                                setChannel(nextChannel);
                                channelRefs.current.get(nextChannel)?.focus();
                              }}
                              className={`flex min-h-[54px] cursor-pointer items-center gap-3 rounded-xl border-2 px-3.5 py-3 text-start transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-primary/40 ${
                                selected
                                  ? 'border-primary-strong bg-selected text-ink'
                                  : 'border-border bg-surface text-ink hover:border-border-strong'
                              }`}
                            >
                              {c === 'INSTAPAY' ? (
                                <span className="flex h-8 w-24 shrink-0 items-center rounded-control bg-[#4b1673] px-2.5">
                                  <img
                                    src={instaPayLogo}
                                    alt=""
                                    width="1024"
                                    height="125"
                                    className="h-auto w-full"
                                    data-testid="payment-logo"
                                  />
                                </span>
                              ) : c === 'MOBILE_WALLET' ? (
                                <img
                                  src={vodafoneLogo}
                                  alt=""
                                  width="32"
                                  height="32"
                                  className="h-8 w-8 shrink-0"
                                  data-testid="payment-logo"
                                />
                              ) : (
                                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border bg-elevated text-primary-strong">
                                  <IconWallet size={17} />
                                </span>
                              )}
                              <span className="min-w-0 flex-1 text-sm font-bold">{channelLabel(c)}</span>
                              {selected ? (
                                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-ink">
                                  <IconCheck size={12} />
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {receiving ? (
                      <div data-testid="recharge-receiving">
                        <PaymentDetails receiving={receiving} compact />
                      </div>
                    ) : null}
                  </section>

                  {/* Step 2: Amount & Transfer Details */}
                  <section className="space-y-4 border-t border-border pt-6">
                    <h2 className="flex items-center gap-2.5 text-base font-extrabold text-ink">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
                        2
                      </span>
                      <span>{ar ? 'المبلغ وبيانات التحويل' : 'Amount & transfer details'}</span>
                    </h2>

                    {/* Full-width Amount + Single-Row Quick Amounts */}
                    <Field
                      id="rch-amount"
                      label={t.fieldAmount}
                      error={fieldErrors.amount}
                      shake={Boolean(fieldErrors.amount)}
                      className="!mb-0"
                    >
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
                        <div className="flex items-stretch overflow-hidden rounded-control border border-border-strong bg-field focus-within:border-primary-strong focus-within:ring-2 focus-within:ring-primary/25 sm:w-52 sm:shrink-0">
                          <input
                            id="rch-amount"
                            name="amount"
                            inputMode="decimal"
                            required
                            aria-invalid={fieldErrors.amount ? true : undefined}
                            aria-describedby={fieldErrors.amount ? 'rch-amount-error' : undefined}
                            value={amount}
                            onChange={(e) => {
                              setAmount(e.target.value);
                              clearFieldError('amount');
                            }}
                            placeholder="300"
                            dir="ltr"
                            className="min-h-[48px] min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-base font-extrabold tabular-nums text-ink outline-none placeholder:font-normal placeholder:text-muted/60"
                          />
                          <span
                            aria-hidden="true"
                            className="inline-flex shrink-0 items-center whitespace-nowrap border-s border-border bg-elevated px-3.5 text-sm font-bold text-ink/80"
                          >
                            {ar ? 'ج.م' : 'EGP'}
                          </span>
                        </div>
                        <div
                          className="grid flex-1 grid-cols-4 gap-2"
                          role="group"
                          aria-label={ar ? 'مبالغ سريعة بالجنيه المصري' : 'Quick EGP amounts'}
                        >
                          {QUICK_AMOUNTS_EGP.map((preset) => {
                            const active = amount.trim() === String(preset);
                            return (
                              <button
                                key={preset}
                                type="button"
                                data-testid={`recharge-quick-amount-${preset}`}
                                aria-pressed={active}
                                onClick={() => {
                                  setAmount(String(preset));
                                  clearFieldError('amount');
                                }}
                                className={`min-h-[44px] cursor-pointer rounded-control border px-2 py-2 text-xs font-bold tabular-nums transition-colors ${
                                  active
                                    ? 'border-primary-strong bg-selected text-primary-strong'
                                    : 'border-border bg-surface text-muted hover:border-border-strong hover:text-ink'
                                }`}
                              >
                                {ar ? `${preset} ج.م` : `EGP ${preset}`}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </Field>

                    {/* Date & Optional Reference */}
                    <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                      <Field
                        id="rch-date"
                        label={t.fieldTransferDate}
                        error={fieldErrors.transferDate}
                        shake={Boolean(fieldErrors.transferDate)}
                      >
                        <FayqDatePicker
                          id="rch-date"
                          name="transferDate"
                          required
                          invalid={Boolean(fieldErrors.transferDate)}
                          value={transferDate}
                          onChange={(next) => {
                            setTransferDate(next);
                            clearFieldError('transferDate');
                          }}
                        />
                      </Field>

                      <Field
                        id="rch-reference"
                        label={
                          ar
                            ? 'رقم العملية / المرجع (اختياري)'
                            : 'Transfer reference (optional)'
                        }
                        hint={
                          ar
                            ? 'يمكن تركه فارغًا إن لم يكن واضحًا في الإيصال؛ صورة الإيصال كافية.'
                            : 'Leave blank if not easy to type — your receipt photo is enough.'
                        }
                      >
                        <input
                          id="rch-reference"
                          name="reference"
                          dir="ltr"
                          placeholder="IPN-90421"
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                          className={textInputClassName(false, `font-mono ${ar ? 'text-end' : ''}`)}
                        />
                      </Field>

                      <Field
                        id="rch-sender"
                        label={`${t.fieldSenderName} *`}
                        error={fieldErrors.senderName}
                        shake={Boolean(fieldErrors.senderName)}
                      >
                        <input
                          id="rch-sender"
                          name="senderName"
                          required
                          aria-invalid={fieldErrors.senderName ? true : undefined}
                          aria-describedby={fieldErrors.senderName ? 'rch-sender-error' : undefined}
                          placeholder={
                            ar ? 'مثال: يوسف حسن محمود' : 'e.g. Youssef Hassan'
                          }
                          value={senderName}
                          onChange={(e) => {
                            setSenderName(e.target.value);
                            clearFieldError('senderName');
                          }}
                          className={textInputClassName(Boolean(fieldErrors.senderName))}
                        />
                      </Field>

                      <Field
                        id="rch-phone"
                        label={`${t.fieldSenderPhone} *`}
                        error={fieldErrors.senderPhone}
                        shake={Boolean(fieldErrors.senderPhone)}
                      >
                        <input
                          id="rch-phone"
                          name="senderPhone"
                          type="tel"
                          required
                          dir="ltr"
                          aria-invalid={fieldErrors.senderPhone ? true : undefined}
                          aria-describedby={fieldErrors.senderPhone ? 'rch-phone-error' : undefined}
                          placeholder="+20 1xxxxxxxxx"
                          value={senderPhone}
                          onChange={(e) => {
                            setSenderPhone(e.target.value);
                            clearFieldError('senderPhone');
                          }}
                          className={textInputClassName(
                            Boolean(fieldErrors.senderPhone),
                            `tabular-nums ${ar ? 'text-end' : ''}`,
                          )}
                        />
                      </Field>
                    </div>
                  </section>

                  {/* Step 3: Receipt Proof Upload */}
                  <section className="space-y-3 border-t border-border pt-6">
                    <h2 className="flex items-center gap-2.5 text-base font-extrabold text-ink">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
                        3
                      </span>
                      <span>{ar ? 'إرفاق صورة الإيصال' : 'Attach receipt proof'}</span>
                    </h2>

                    <Field
                      id="rch-proof"
                      label={ar ? 'صورة الإيصال *' : 'Receipt proof *'}
                      error={fileError ?? undefined}
                      className="!mb-0"
                    >
                      <div
                        className={`rounded-xl border border-dashed p-4 transition-colors focus-within:ring-2 ${
                          fileError
                            ? 'fayq-shake border-error-fg bg-error-bg/20 focus-within:ring-error-fg/25'
                            : 'border-border-strong bg-field hover:border-primary/70 focus-within:border-primary-strong focus-within:ring-primary/25'
                        }`}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex min-w-0 items-start gap-2.5 text-xs font-semibold text-muted sm:text-sm">
                            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-border bg-surface text-primary-strong">
                              <IconUpload size={17} />
                            </span>
                            <div className="min-w-0">
                              <p className="text-ink/90">
                                {ar
                                  ? 'أرفق صورة واضحة أو مستندًا يظهر فيه المبلغ ورقم العملية.'
                                  : 'Attach a clear image or PDF showing the amount and reference.'}
                              </p>
                              <p className="mt-0.5 text-xs text-ink/70">
                                <span dir="ltr" className="inline-block font-mono">JPG / PNG / PDF</span>
                                {' · '}
                                {ar ? 'بحد أقصى 5 م.ب' : 'up to 5 MB'}
                              </p>
                              <p className="mt-1 truncate text-xs text-muted">
                                {file
                                  ? file.name
                                  : ar
                                    ? 'لم يتم اختيار ملف بعد'
                                    : 'No file chosen yet'}
                              </p>
                            </div>
                          </div>
                          <label
                            htmlFor="rch-proof"
                            className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-control border border-border-strong bg-elevated px-4 py-2 text-sm font-bold text-ink transition-colors hover:border-primary-strong hover:text-primary-strong"
                          >
                            <IconUpload size={15} />
                            <span>
                              {file
                                ? ar
                                  ? 'تغيير الملف'
                                  : 'Change file'
                                : ar
                                  ? 'اختيار ملف'
                                  : 'Choose file'}
                            </span>
                          </label>
                        </div>
                        <input
                          ref={fileInputRef}
                          id="rch-proof"
                          aria-describedby={fileError ? 'rch-proof-error' : undefined}
                          aria-invalid={fileError ? true : undefined}
                          name="proof"
                          type="file"
                          required
                          accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                          onChange={(e) => {
                            const picked = e.target.files?.[0] ?? null;
                            const gen = ++pickGenRef.current;
                            setFileError(null);
                            if (!picked) {
                              setCompressing(false);
                              setUploadStage('idle');
                              setFile(null);
                              return;
                            }
                            setCompressing(true);
                            setUploadStage('compressing');
                            void compressPhotoIfNeeded(picked)
                              .then((ready) => {
                                if (pickGenRef.current !== gen) return;
                                setFile(ready);
                              })
                              .finally(() => {
                                if (pickGenRef.current === gen) {
                                  setCompressing(false);
                                  setUploadStage('idle');
                                }
                              });
                          }}
                          className="sr-only"
                        />
                      </div>
                      {uploadStage !== 'idle' ? (
                        <div role="status" className="mt-2.5 space-y-1.5" data-testid="recharge-upload-progress">
                          <p className="text-xs font-bold text-primary-strong">
                            {uploadStage === 'compressing'
                              ? ar
                                ? 'جاري تجهيز وضغط صورة الإيصال…'
                                : 'Optimizing receipt image…'
                              : uploadStage === 'encoding'
                                ? ar
                                  ? 'جاري تجهيز الملف للرفع…'
                                  : 'Preparing receipt for upload…'
                                : ar
                                  ? 'جاري إرسال طلب الشحن…'
                                  : 'Uploading recharge request…'}
                          </p>
                          <ProgressBar
                            label={ar ? 'تقدم رفع الإيصال' : 'Receipt upload progress'}
                          />
                        </div>
                      ) : null}
                    </Field>

                    {file ? (
                      <div
                        role="status"
                        className="space-y-3 rounded-control border border-success-fg/40 bg-success-bg/70 p-3.5 text-xs font-semibold text-success-fg sm:text-sm"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="flex min-w-0 flex-1 items-start gap-2">
                            <IconCheck size={16} className="mt-0.5 shrink-0" />
                            <span className="min-w-0 break-words">
                              {ar ? 'صورة الإيصال' : 'Selected proof'}: {file.name} ·{' '}
                              <span className="tabular-nums">{Math.ceil(file.size / 1024)} KB</span>.{' '}
                              {ar
                                ? 'سيُرفق عند إرسال الطلب، ويُضاف الرصيد إلى محفظتك بعد مراجعة الإدارة للتحويل فقط.'
                                : 'Attached when you submit; credit follows admin verification only.'}
                            </span>
                          </p>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            data-testid="recharge-remove-proof"
                            onClick={() => {
                              pickGenRef.current += 1;
                              setCompressing(false);
                              setUploadStage('idle');
                              setFile(null);
                              setFileError(null);
                              if (fileInputRef.current) fileInputRef.current.value = '';
                            }}
                          >
                            {ar ? 'إزالة الملف' : 'Remove file'}
                          </Button>
                        </div>
                        {previewUrl ? (
                          <img
                            src={previewUrl}
                            alt={ar ? 'معاينة صورة الإيصال' : 'Selected receipt preview'}
                            data-testid="recharge-proof-preview"
                            className="max-h-60 w-auto rounded-control border border-border bg-surface object-contain"
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </section>
                </fieldset>

                {(() => {
                  const formReady =
                    !busy &&
                    !compressing &&
                    channelOptions.length > 0 &&
                    piastres !== null &&
                    piastres > 0 &&
                    Boolean(transferDate.trim()) &&
                    Boolean(senderName.trim()) &&
                    Boolean(senderPhone.trim()) &&
                    file !== null;
                  return (
                    <>
                      {!formReady && !busy && !compressing && channelOptions.length > 0 ? (
                        <p className="mt-5 text-sm font-medium text-ink/80">
                          {ar
                            ? 'أكمل بيانات التحويل المطلوبة (*) وأرفق صورة الإيصال لتفعيل زر الإرسال.'
                            : 'Complete the required transfer details (*) and attach your receipt proof to enable submission.'}
                        </p>
                      ) : null}
                      <FormActions>
                        <Button
                          type="submit"
                          disabled={!formReady}
                          className="disabled:!border-primary/45 disabled:!bg-primary/20 disabled:!text-ink/80"
                          disabledReason={
                            busy || compressing
                              ? undefined
                              : !channelOptions.length
                                ? {
                                    ar: 'لا توجد طريقة تحويل متاحة حاليًا. يرجى التواصل مع فريق الدعم قبل إرسال طلب شحن.',
                                    en: 'No transfer method is available. Contact support before sending a recharge request.',
                                  }
                                : {
                                    ar: 'أكمل بيانات التحويل وأرفق صورة الإيصال أولًا.',
                                    en: 'Complete transfer details and attach receipt proof first.',
                                  }
                          }
                        >
                          <span key={busy ? 'busy' : 'idle'} className="fayq-label-swap inline-flex items-center">
                            {busy ? <Loading text={t.submitting} /> : t.submitRecharge}
                          </span>
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => go('#/wallet')}>
                          {t.cancel}
                        </Button>
                      </FormActions>
                    </>
                  );
                })()}
              </form>
            </Card>
            ) : null}
          </div>
        </Container>
      </section>
    </main>
  );
}
