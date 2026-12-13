import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import instaPayLogo from '../../../assets/payments/instapay.png';
import vodafoneLogo from '../../../assets/payments/vodafone.svg';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { StatusBadge } from '../../../components/ui/Dialog';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FayqDatePicker } from '../../../components/ui/FayqDatePicker';
import { IconArrowStart, IconCheck, IconUpload, IconWallet } from '../../../components/ui/Icons';
import { Notice, Loading } from '../../../components/ui/Notice';
import { submitRecharge } from '../api/client';
import { newIdempotencyKey } from '../../../utils';
import { compressPhotoIfNeeded } from '../../../utils/compressImage';
import { usePaymentInstructions } from '../hooks/useWallet';
import { Money } from '../components/Money';
import type { RechargeChannel } from '../types/models';
import { PaymentDetails } from '../components/PaymentDetails';

function egpToPiastres(raw: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(raw.trim())) return null;
  const [pounds, frac = ''] = raw.trim().split('.');
  return Number(pounds) * 100 + Number((frac + '00').slice(0, 2));
}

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
    const raw = new URLSearchParams(query).get('amount')?.trim() ?? '';
    if (/^\d+(\.\d{1,2})?$/.test(raw) && Number(raw) > 0) return raw;
  } catch {
    /* ignore */
  }
  return '';
}

export function RechargePage({ go }: { go: (hash: string) => void }): JSX.Element {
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
  const [busy, setBusy] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const keyRef = useRef<string | null>(null);
  const pickGenRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const piastres = useMemo(() => egpToPiastres(amount), [amount]);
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

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy || compressing || !channelOptions.length) return;
    setErrorCode(null);
    if (file === null) {
      setFileError(t.proofRequired);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFileError(t.proofTooLarge);
      return;
    }
    if (piastres === null || channel === '') {
      setErrorCode('VALIDATION_ERROR');
      return;
    }
    setBusy(true);
    try {
      const proofBase64 = await fileToBase64(file).catch(() => {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Unreadable proof file.');
      });
      if (keyRef.current === null) {
        keyRef.current = newIdempotencyKey();
      }
      const created = await submitRecharge({
        amountPiastres: piastres,
        channel,
        reference,
        senderName,
        senderPhone,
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
      setBusy(false);
    }
  }

  if (doneId !== null) {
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
                <Button onClick={() => go('#/wallet')}>{t.backToWallet}</Button>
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

              <Notice kind="info" inline>
                {t.rechargeNoAutoCredit}
              </Notice>
            </div>

            {instructions === null ? (
              <div className="space-y-2">
                <Notice kind={instructionsError ? 'error' : 'info'}>
                  {instructionsError
                    ? ar
                      ? 'ما قدرناش نحمّل طرق التحويل. جرّب تاني.'
                      : 'Could not load transfer methods. Please retry.'
                    : t.loading}
                </Notice>
                {instructionsError ? (
                  <Button variant="secondary" onClick={() => void reload()}>
                    {t.retry}
                  </Button>
                ) : null}
              </div>
            ) : !channelOptions.length ? (
              <Notice kind="info">
                {ar
                  ? 'الشحن متوقف مؤقتًا دلوقتي. تواصل مع فريق الدعم.'
                  : 'Recharge is temporarily unavailable. Contact support.'}
              </Notice>
            ) : null}

            {errorCode !== null ? <Notice kind="error">{localizeCode(t, errorCode)}</Notice> : null}

            {/* Unified Single-Column Flow Card */}
            <Card elevated className="form-card min-w-0 rounded-2xl !p-5 sm:!p-6">
              <form onSubmit={(e) => void onSubmit(e)} noValidate>
                <fieldset disabled={busy || !channelOptions.length} className="space-y-6">
                  {/* Step 1: Choose Method & Transfer Funds */}
                  <section className="space-y-4">
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
                        {ar ? '١' : '1'}
                      </span>
                      <div>
                        <h2 className="text-base font-extrabold text-ink">
                          {ar ? 'اختار طريقة التحويل وحوّل المبلغ' : 'Choose transfer method & send funds'}
                        </h2>
                        <p className="mt-0.5 text-xs text-muted">
                          {ar
                            ? 'اختار الطريقة اللي هتحوّل منها، وانسخ الرقم أو العنوان الظاهر تحتها.'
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
                        {channelOptions.map((c) => {
                          const selected = channel === c;
                          return (
                            <button
                              key={c}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              data-testid={`recharge-channel-${c.toLowerCase()}`}
                              onClick={() => setChannel(c)}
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
                        {ar ? '٢' : '2'}
                      </span>
                      <span>{ar ? 'المبلغ وبيانات التحويل' : 'Amount & transfer details'}</span>
                    </h2>

                    {/* Full-width Amount + Single-Row Quick Amounts */}
                    <Field id="rch-amount" label={t.fieldAmount} className="!mb-0">
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
                        <div className="relative flex items-center sm:w-48 sm:shrink-0">
                          <input
                            id="rch-amount"
                            name="amount"
                            inputMode="decimal"
                            required
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            placeholder={ar ? 'مثال: 600' : 'e.g. 600'}
                            dir="ltr"
                            className={textInputClassName(
                              false,
                              'pr-14 font-extrabold tabular-nums placeholder:font-normal placeholder:text-muted/50',
                            )}
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute right-3.5 text-xs font-bold text-muted"
                          >
                            {ar ? 'ج.م' : 'EGP'}
                          </span>
                        </div>
                        <div
                          className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4"
                          role="group"
                          aria-label={ar ? 'مبالغ سريعة بالجنيه' : 'Quick EGP amounts'}
                        >
                          {QUICK_AMOUNTS_EGP.map((preset) => {
                            const active = amount.trim() === String(preset);
                            return (
                              <button
                                key={preset}
                                type="button"
                                data-testid={`recharge-quick-amount-${preset}`}
                                aria-pressed={active}
                                onClick={() => setAmount(String(preset))}
                                className={`min-h-[44px] cursor-pointer rounded-control border px-2.5 py-2 text-xs font-bold tabular-nums transition-colors ${
                                  active
                                    ? 'border-primary-strong bg-selected text-primary-strong'
                                    : 'border-border bg-surface text-muted hover:border-border-strong hover:text-ink'
                                }`}
                              >
                                {preset} {ar ? 'ج.م' : 'EGP'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      {piastres !== null ? (
                        <p className="mt-1.5 text-xs font-bold text-primary-strong">
                          <Money piastres={piastres} />
                        </p>
                      ) : null}
                    </Field>

                    {/* Date & Optional Reference */}
                    <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                      <Field id="rch-date" label={t.fieldTransferDate}>
                        <FayqDatePicker
                          id="rch-date"
                          name="transferDate"
                          required
                          value={transferDate}
                          onChange={setTransferDate}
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
                            ? 'لو مش واضح في الإيصال سيبه فاضي — صورة الإيصال كفاية.'
                            : 'Leave blank if not easy to type — your receipt photo is enough.'
                        }
                      >
                        <input
                          id="rch-reference"
                          name="reference"
                          dir="ltr"
                          placeholder={ar ? 'اختياري' : 'Optional'}
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                          className={textInputClassName(false, 'font-mono')}
                        />
                      </Field>

                      <Field id="rch-sender" label={t.fieldSenderName}>
                        <input
                          id="rch-sender"
                          name="senderName"
                          required
                          placeholder={
                            ar ? 'اسم صاحب الحساب المحوّل منه' : 'Name on the sending account'
                          }
                          value={senderName}
                          onChange={(e) => setSenderName(e.target.value)}
                          className={textInputClassName(false)}
                        />
                      </Field>

                      <Field id="rch-phone" label={t.fieldSenderPhone}>
                        <input
                          id="rch-phone"
                          name="senderPhone"
                          type="tel"
                          required
                          dir="ltr"
                          placeholder="+2010…"
                          value={senderPhone}
                          onChange={(e) => setSenderPhone(e.target.value)}
                          className={textInputClassName(false, 'tabular-nums')}
                        />
                      </Field>
                    </div>
                  </section>

                  {/* Step 3: Receipt Proof Upload */}
                  <section className="space-y-3 border-t border-border pt-6">
                    <h2 className="flex items-center gap-2.5 text-base font-extrabold text-ink">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
                        {ar ? '٣' : '3'}
                      </span>
                      <span>{ar ? 'ارفع صورة الإيصال' : 'Attach receipt proof'}</span>
                    </h2>

                    <Field
                      id="rch-proof"
                      label={t.fieldProof}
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
                        <div className="mb-3 flex items-center gap-2.5 text-xs font-semibold text-muted sm:text-sm">
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border bg-surface text-primary-strong">
                            <IconUpload size={17} />
                          </span>
                          <span>
                            {ar
                              ? 'اختار صورة أو ملف PDF واضح يظهر فيه المبلغ ورقم العملية (بحد أقصى 5 م.ب)'
                              : 'Choose a clear image or PDF showing the amount and reference (up to 5 MB)'}
                          </span>
                        </div>
                        <input
                          ref={fileInputRef}
                          id="rch-proof"
                          aria-describedby={fileError ? 'rch-proof-error' : undefined}
                          aria-invalid={fileError ? true : undefined}
                          name="proof"
                          type="file"
                          required
                          accept=".jpg,.jpeg,.png,.webp"
                          onChange={(e) => {
                            const picked = e.target.files?.[0] ?? null;
                            const gen = ++pickGenRef.current;
                            setFileError(null);
                            if (!picked) {
                              setCompressing(false);
                              setFile(null);
                              return;
                            }
                            setCompressing(true);
                            void compressPhotoIfNeeded(picked)
                              .then((ready) => {
                                if (pickGenRef.current !== gen) return;
                                setFile(ready);
                              })
                              .finally(() => {
                                if (pickGenRef.current === gen) setCompressing(false);
                              });
                          }}
                          className="w-full cursor-pointer rounded-control border border-border bg-surface px-3 py-2.5 text-sm text-ink file:me-3 file:cursor-pointer file:rounded-control file:border-0 file:bg-elevated file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-ink hover:file:bg-interactive"
                        />
                      </div>
                      {compressing ? (
                        <p role="status" className="mt-2 text-xs font-bold text-primary-strong">
                          {ar ? 'جاري تجهيز وضغط صورة الإيصال…' : 'Optimizing receipt image…'}
                        </p>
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
                                ? 'هتترفع مع إرسال الطلب، والرصيد بينزل في محفظتك بعد مراجعة الإدارة للتحويل بس.'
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

                <FormActions>
                  <Button
                    type="submit"
                    disabled={busy || compressing || !channelOptions.length}
                    disabledReason={
                      busy || compressing
                        ? undefined
                        : {
                            ar: 'مفيش طريقة تحويل متاحة دلوقتي. تواصل مع فريق الدعم قبل ما تبعت طلب شحن.',
                            en: 'No transfer method is available. Contact support before sending a recharge request.',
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
              </form>
            </Card>
          </div>
        </Container>
      </section>
    </main>
  );
}
