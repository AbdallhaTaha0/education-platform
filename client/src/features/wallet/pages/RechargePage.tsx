import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ApiError, useAuth } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { StatusBadge } from '../../../components/ui/Dialog';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { IconArrowEnd, IconCheck, IconUpload } from '../../../components/ui/Icons';
import { Notice, Loading } from '../../../components/ui/Notice';
import { submitRecharge } from '../api/client';
import { newIdempotencyKey } from '../../../utils';
import { compressPhotoIfNeeded } from '../../../utils/compressImage';
import { useWallet } from '../hooks/useWallet';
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
  const { user } = useAuth();
  const { instructions, instructionsError, reload } = useWallet();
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
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const keyRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prefilledUser = useRef(false);

  useEffect(() => {
    if (prefilledUser.current || !user) return;
    prefilledUser.current = true;
    const defaultName = user.displayName?.trim();
    if (defaultName) setSenderName((prev) => prev || defaultName);
    if (user.phone?.trim()) setSenderPhone((prev) => prev || user.phone.trim());
  }, [user]);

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

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy || !channelOptions.length) return;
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

  const stepSummary = [
    [ar ? '١' : '1', ar ? 'المبلغ وطريقة التحويل' : 'Amount & method', piastres !== null && channel !== ''],
    [
      ar ? '٢' : '2',
      ar ? 'بيانات التحويل' : 'Transfer details',
      Boolean(reference.trim() && transferDate && senderName.trim() && senderPhone.trim()),
    ],
    [ar ? '٣' : '3', ar ? 'ارفع صورة الإيصال' : 'Receipt proof', file !== null && !fileError],
  ] as const;

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <div className="mx-auto max-w-4xl">
            <div className="mb-5">
              <h1 className="page-title text-ink">{t.rechargeTitle}</h1>
              <div className="mt-3">
                <Notice kind="info" inline>
                  {t.rechargeNoAutoCredit}
                </Notice>
              </div>
            </div>

            {instructions === null ? (
              <div className="mb-4">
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

            <div
              className={
                receiving
                  ? 'grid items-start gap-6 lg:grid-cols-[0.9fr_1.15fr]'
                  : 'mx-auto max-w-2xl'
              }
            >
              {receiving ? (
                <aside className="min-w-0 lg:sticky lg:top-24" data-testid="recharge-receiving">
                  <PaymentDetails receiving={receiving} stacked />
                </aside>
              ) : null}

              <Card elevated className="form-card min-w-0 rounded-2xl !p-5 sm:!p-6">
                {/* Visual 3-step connector header */}
                <ol
                  aria-label={ar ? 'خطوات طلب الشحن' : 'Recharge steps'}
                  className="mb-6 flex flex-wrap items-center gap-2 rounded-control border border-border bg-field px-3.5 py-2.5 text-xs font-bold"
                >
                  {stepSummary.map(([num, label, done], idx) => (
                    <li key={num} className="inline-flex items-center gap-2">
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tabular-nums ${
                          done
                            ? 'bg-primary text-primary-ink'
                            : 'border border-border-strong bg-elevated text-ink'
                        }`}
                      >
                        {done ? <IconCheck size={13} /> : num}
                      </span>
                      <span className={done ? 'text-primary-strong' : 'text-muted'}>{label}</span>
                      {idx < stepSummary.length - 1 ? (
                        <IconArrowEnd size={14} className="text-muted" />
                      ) : null}
                    </li>
                  ))}
                </ol>

                <form onSubmit={(e) => void onSubmit(e)} noValidate>
                  <fieldset disabled={busy || !channelOptions.length} className="space-y-5">
                    {/* Step 1: Amount & Channel */}
                    <section className="pt-1">
                      <h2 className="mb-3.5 flex items-center gap-2.5 text-base font-extrabold text-ink">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
                          {ar ? '١' : '1'}
                        </span>
                        <span>{ar ? 'المبلغ وطريقة التحويل' : 'Amount & transfer method'}</span>
                      </h2>
                      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                        <Field id="rch-amount" label={t.fieldAmount}>
                          <input
                            id="rch-amount"
                            name="amount"
                            inputMode="decimal"
                            required
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            placeholder="600"
                            dir="ltr"
                            className={textInputClassName(false, 'tabular-nums')}
                          />
                          <div
                            className="mt-2 flex flex-wrap gap-1.5"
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
                                  className={`min-h-[44px] cursor-pointer rounded-control border px-3 py-1.5 text-xs font-bold tabular-nums transition-colors ${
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
                          {piastres !== null ? (
                            <p className="mt-1.5 text-xs font-bold text-primary-strong">
                              <Money piastres={piastres} />
                            </p>
                          ) : null}
                        </Field>

                        <Field id="rch-channel" label={t.fieldChannel}>
                          <FayqSelect
                            id="rch-channel"
                            name="channel"
                            required
                            value={channel}
                            onChange={(val) => setChannel(val as RechargeChannel | '')}
                            options={[
                              { value: '', label: t.selectChannel },
                              ...channelOptions.map((c) => ({
                                value: c,
                                label:
                                  c === 'INSTAPAY'
                                    ? t.channelInstapay
                                    : c === 'BANK_TRANSFER'
                                      ? t.channelBank
                                      : t.channelMobile,
                              })),
                            ]}
                          />
                        </Field>
                      </div>
                    </section>

                    {/* Step 2: Transfer Details */}
                    <section className="border-t border-border pt-5">
                      <h2 className="mb-3.5 flex items-center gap-2.5 text-base font-extrabold text-ink">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-primary text-xs font-extrabold tabular-nums text-primary-ink">
                          {ar ? '٢' : '2'}
                        </span>
                        <span>{ar ? 'بيانات التحويل' : 'Transfer details'}</span>
                      </h2>
                      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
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

                        <Field id="rch-date" label={t.fieldTransferDate}>
                          <input
                            id="rch-date"
                            name="transferDate"
                            type="date"
                            required
                            value={transferDate}
                            onChange={(e) => setTransferDate(e.target.value)}
                            className={textInputClassName(false, 'tabular-nums')}
                          />
                        </Field>

                        <Field id="rch-sender" label={t.fieldSenderName}>
                          <input
                            id="rch-sender"
                            name="senderName"
                            required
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
                            className={textInputClassName(false)}
                          />
                        </Field>
                      </div>
                    </section>

                    {/* Step 3: Receipt Proof Upload */}
                    <section className="rounded-control border border-border bg-field/60 p-4 sm:p-5">
                      <h2 className="mb-3.5 flex items-center gap-2.5 text-base font-extrabold text-ink">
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
                              ? 'border-error-fg bg-error-bg/20 focus-within:ring-error-fg/25'
                              : 'border-border-strong bg-surface/80 hover:border-primary/70 focus-within:border-primary-strong focus-within:ring-primary/25'
                          }`}
                        >
                          <div className="mb-3 flex items-center gap-2.5 text-xs font-semibold text-muted sm:text-sm">
                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border bg-elevated text-primary-strong">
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
                            accept=".jpg,.jpeg,.png,.pdf"
                            onChange={(e) => {
                              const picked = e.target.files?.[0] ?? null;
                              setFileError(null);
                              if (!picked) {
                                setFile(null);
                                return;
                              }
                              void compressPhotoIfNeeded(picked).then((ready) => setFile(ready));
                            }}
                            className="w-full cursor-pointer rounded-control border border-border bg-field px-3 py-2.5 text-sm text-ink file:me-3 file:cursor-pointer file:rounded-control file:border-0 file:bg-elevated file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-ink hover:file:bg-interactive"
                          />
                        </div>
                      </Field>
                      {file ? (
                        <div
                          role="status"
                          className="mt-3 space-y-3 rounded-control border border-success-fg/40 bg-success-bg/70 p-3.5 text-xs font-semibold text-success-fg sm:text-sm"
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
                      disabled={busy || !channelOptions.length}
                      disabledReason={
                        busy
                          ? undefined
                          : {
                              ar: 'مفيش طريقة تحويل متاحة دلوقتي. تواصل مع فريق الدعم قبل ما تبعت طلب شحن.',
                              en: 'No transfer method is available. Contact support before sending a recharge request.',
                            }
                      }
                    >
                      {busy ? <Loading text={t.submitting} /> : t.submitRecharge}
                    </Button>
                    <Button variant="secondary" disabled={busy} onClick={() => go('#/wallet')}>
                      {t.cancel}
                    </Button>
                  </FormActions>
                </form>
              </Card>
            </div>
          </div>
        </Container>
      </section>
    </main>
  );
}
