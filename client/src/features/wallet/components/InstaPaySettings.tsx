import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../../../auth';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { FormActions } from '../../../components/ui/FormActions';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { IconCheck, IconTrash, IconUpload, IconWallet } from '../../../components/ui/Icons';
import { Notice } from '../../../components/ui/Notice';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';

interface Settings {
  qrUrl?: string | null;
  enabled: boolean;
  accountLabel: string;
  instructionsAr: string;
  instructionsEn: string;
  version: number;
}

export function InstaPaySettings({
  method = 'instapay',
  expanded = false,
}: {
  method?: 'instapay' | 'vodafone-cash';
  expanded?: boolean;
}): JSX.Element {
  const brand = method === 'instapay' ? 'InstaPay' : 'Vodafone Cash';
  const brandAr = method === 'instapay' ? 'إنستاباي' : 'فودافون كاش';
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string) =>
    ar ? a.replace(/InstaPay/g, brandAr) : e.replace(/InstaPay/g, brand);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [qrMessage, setQrMessage] = useState('');
  const [confirmRemoveQr, setConfirmRemoveQr] = useState(false);
  const dirty = !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const confirmLeave = useUnsavedChanges(
    dirty || !!qrFile,
    label(
      'تعديلات InstaPay لسه ما اتحفظتش. متأكد إنك عايز تخرج من غير حفظ؟',
      'InstaPay changes are unsaved. Discard this edit?',
    ),
  );

  async function load() {
    setBusy(true);
    setError('');
    setDone(false);
    try {
      const r = await apiFetch<{ data: Settings }>(`/admin/payment-settings/${method}`);
      setSaved(r.data);
      setDraft(r.data);
      setQrFile(null);
      setQrMessage('');
    } catch {
      setError('load');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !draft || !event.currentTarget.reportValidity()) return;
    setBusy(true);
    setError('');
    setDone(false);
    try {
      const r = await apiFetch<{ data: Settings }>(`/admin/payment-settings/${method}`, {
        method: 'PUT',
        retryOnAuth: true,
        body: {
          enabled: draft.enabled,
          accountLabel: draft.accountLabel,
          instructionsAr: draft.instructionsAr,
          instructionsEn: draft.instructionsEn,
          version: draft.version,
        },
      });
      setSaved(r.data);
      setDraft(r.data);
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'OFFER_CHANGED' ? 'conflict' : 'save');
    } finally {
      setBusy(false);
    }
  }

  function edit<K extends keyof Settings>(key: K, value: Settings[K]) {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
    setDone(false);
  }

  async function changeQr(remove = false) {
    if (busy || !draft || dirty || draft.version === 0 || (!remove && !qrFile)) return;
    setBusy(true);
    setQrMessage('');
    setError('');
    try {
      const base64 =
        !remove && qrFile
          ? await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
              reader.onerror = () => reject(new Error('read'));
              reader.readAsDataURL(qrFile);
            })
          : undefined;
      const result = await apiFetch<{ data: Settings }>('/admin/payment-settings/instapay/qr', {
        method: remove ? 'DELETE' : 'POST',
        retryOnAuth: true,
        body: remove
          ? { version: draft.version }
          : { version: draft.version, filename: qrFile!.name, mime: qrFile!.type, base64 },
      });
      setSaved(result.data);
      setDraft(result.data);
      setQrFile(null);
      setQrMessage(remove ? 'removed' : 'saved');
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'OFFER_CHANGED' ? 'conflict' : 'save');
    } finally {
      setBusy(false);
    }
  }

  const Wrapper = expanded ? 'div' : 'details';
  return (
    <Wrapper
      className="my-4 rounded-2xl border border-border bg-surface p-4 sm:p-5"
      data-testid={`${method}-settings`}
    >
      {!expanded ? (
        <summary className="inline-flex cursor-pointer items-center gap-2 font-bold text-ink">
          <IconWallet size={16} className="text-admin" />
          <span>{label('إعدادات استقبال InstaPay', 'InstaPay receiving settings')}</span>
        </summary>
      ) : null}
      <p className="my-3 text-sm text-muted">
        {label(
          'البيانات دي بتظهر للطلاب أول ما تحفظها. الشحن يدوي؛ اتأكد من التحويل وصورة الإيصال قبل ما تعتمد الرصيد.',
          'Students see saved details immediately. Recharge is manual; verify the transfer and receipt before approving credit.',
        )}
      </p>
      {error ? (
        <Notice kind="error">
          {error === 'conflict'
            ? label(
                'في مشرف تاني عدّل البيانات دي. حدّث البيانات الأول قبل الحفظ.',
                'Another admin changed the details. Reload before saving.',
              )
            : label(
                'ما قدرناش نحمّل أو نحفظ البيانات. راجعها وجرّب تاني.',
                'Could not load or save the details. Check them and retry.',
              )}
        </Notice>
      ) : null}
      {done ? (
        <Notice kind="success">
          {label('تم حفظ بيانات InstaPay بنجاح.', 'InstaPay details saved.')}
        </Notice>
      ) : null}
      {draft ? (
        <form onSubmit={(e) => void submit(e)}>
          <fieldset disabled={busy} className="space-y-4">
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-bold text-ink">
              <input
                id={`${method}-enabled`}
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => edit('enabled', e.target.checked)}
                className="h-4 w-4"
              />
              <span>{label('تفعيل الشحن عن طريق InstaPay', 'Enable InstaPay recharge')}</span>
            </label>
            <Field
              id={`${method}-account`}
              label={label('رقم أو عنوان استقبال InstaPay', 'InstaPay receiving phone or address')}
              dir="ltr"
              className="!mb-0"
            >
              <input
                id={`${method}-account`}
                dir="ltr"
                required={draft.enabled}
                maxLength={200}
                value={draft.accountLabel}
                onChange={(e) => edit('accountLabel', e.target.value)}
                className={`${textInputClassName(false)} font-mono`}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id={`${method}-ar`}
                label={label(
                  'اسم المستلم وتعليمات التحويل بالعربية',
                  'Recipient and transfer instructions in Arabic',
                )}
                className="!mb-0"
              >
                <textarea
                  id={`${method}-ar`}
                  dir="rtl"
                  rows={4}
                  required={draft.enabled}
                  maxLength={2000}
                  value={draft.instructionsAr}
                  onChange={(e) => edit('instructionsAr', e.target.value)}
                  className={textInputClassName(false)}
                />
              </Field>
              <Field
                id={`${method}-en`}
                label={label(
                  'اسم المستلم وتعليمات التحويل بالإنجليزية',
                  'Recipient and transfer instructions in English',
                )}
                dir="ltr"
                className="!mb-0"
              >
                <textarea
                  id={`${method}-en`}
                  dir="ltr"
                  rows={4}
                  required={draft.enabled}
                  maxLength={2000}
                  value={draft.instructionsEn}
                  onChange={(e) => edit('instructionsEn', e.target.value)}
                  className={textInputClassName(false)}
                />
              </Field>
            </div>
            <FormActions>
              <Button type="submit" variant="admin" disabled={busy}>
                <IconCheck size={16} />
                <span>{label('حفظ بيانات InstaPay', 'Save InstaPay details')}</span>
              </Button>
            </FormActions>
          </fieldset>
        </form>
      ) : null}

      {method === 'instapay' && draft ? (
        <section
          className="mt-6 rounded-xl border border-border bg-field/40 p-4 sm:p-5"
          aria-labelledby="instapay-qr-heading"
          data-testid="instapay-qr-settings"
        >
          <h3 id="instapay-qr-heading" className="text-base font-extrabold text-ink">
            {label('صورة QR لحساب InstaPay', 'InstaPay account QR image')}
          </h3>
          <p className="my-2.5 text-sm text-muted">
            {label(
              'ارفع صورة PNG أو JPEG بحد أقصى 128 كيلوبايت. اتأكد إن الكود خاص بحساب الاستقبال، وهيظهر للطلاب فور الرفع. احفظ أي تعديلات في بيانات الحساب الأول.',
              'Upload a PNG or JPEG up to 128 KiB. Verify the QR belongs to the receiving account; students see it after upload. Save receiving-detail edits first.',
            )}
          </p>
          {draft.qrUrl?.startsWith('/api/admin/payment-settings/instapay/qr?') ? (
            <div className="my-3 inline-flex rounded-xl border border-border bg-white p-3">
              <img
                src={draft.qrUrl}
                alt={label('معاينة QR لحساب InstaPay', 'InstaPay QR preview')}
                className="h-auto max-h-60 max-w-full object-contain"
                data-testid="admin-instapay-qr"
              />
            </div>
          ) : null}
          <Field id="instapay-qr-file" label={label('اختار صورة QR', 'Choose QR image')} className="!mb-0">
            <input
              key={draft.version}
              id="instapay-qr-file"
              type="file"
              accept="image/png,image/jpeg"
              disabled={busy}
              className="w-full max-w-full cursor-pointer rounded-xl border border-dashed border-border-strong bg-surface px-3 py-2.5 text-xs text-ink file:me-3 file:rounded-lg file:border-0 file:bg-elevated file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-ink"
              onChange={(e) => {
                const file = e.target.files?.[0];
                setQrMessage('');
                if (
                  file &&
                  (!['image/png', 'image/jpeg'].includes(file.type) ||
                    file.size > 128 * 1024 ||
                    file.size === 0)
                ) {
                  setQrFile(null);
                  e.target.value = '';
                  setQrMessage('invalid');
                } else {
                  setQrFile(file ?? null);
                }
              }}
            />
          </Field>
          {qrFile ? (
            <p className="mt-2 text-xs font-semibold tabular-nums text-muted">
              {qrFile.name} ({Math.ceil(qrFile.size / 1024)} KB)
            </p>
          ) : null}
          {dirty || draft.version === 0 ? (
            <p className="mt-2 text-sm text-muted">
              {label(
                'احفظ بيانات الحساب الأول قبل ما ترفع أو تحذف صورة QR.',
                'Save receiving details before uploading or removing the QR image.',
              )}
            </p>
          ) : null}
          <FormActions className="mt-4">
            <Button
              variant="admin"
              size="sm"
              disabled={busy || dirty || draft.version === 0 || !qrFile}
              onClick={() => void changeQr()}
              data-testid="upload-instapay-qr"
            >
              <IconUpload size={15} />
              <span>{label('رفع / استبدال صورة QR', 'Upload / replace QR image')}</span>
            </Button>
            {draft.qrUrl ? (
              <Button
                variant="danger"
                size="sm"
                disabled={busy || dirty}
                onClick={() => setConfirmRemoveQr(true)}
                data-testid="remove-instapay-qr"
              >
                <IconTrash size={15} />
                <span>{label('حذف صورة QR', 'Remove QR image')}</span>
              </Button>
            ) : null}
          </FormActions>
          {qrMessage ? (
            <p role="status" className="mt-3 text-sm font-semibold text-ink">
              {qrMessage === 'invalid'
                ? label(
                    'اختار صورة PNG أو JPEG صالحة بحد أقصى 128 كيلوبايت.',
                    'Choose a valid PNG or JPEG up to 128 KiB.',
                  )
                : qrMessage === 'removed'
                  ? label('تم حذف صورة QR.', 'QR image removed.')
                  : label('تم حفظ صورة QR.', 'QR image saved.')}
            </p>
          ) : null}
        </section>
      ) : null}

      <FormActions>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            void confirmLeave().then((ok) => {
              if (ok) void load();
            });
          }}
        >
          {label('إعادة تحميل البيانات', 'Reload details')}
        </Button>
      </FormActions>
      <ConfirmDialog
        open={confirmRemoveQr}
        title={label('حذف صورة QR', 'Remove QR image')}
        body={label(
          'عايز تحذف صورة QR بس؟ بيانات الحساب نفسها هتفضل محفوظة زي ما هي.',
          'Remove only the QR image? Receiving details will remain.',
        )}
        confirmLabel={label('حذف صورة QR', 'Remove QR image')}
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onConfirm={() => {
          setConfirmRemoveQr(false);
          void changeQr(true);
        }}
        onCancel={() => setConfirmRemoveQr(false)}
      />
    </Wrapper>
  );
}
