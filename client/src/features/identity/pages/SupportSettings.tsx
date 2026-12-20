import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { Loading, Notice } from '../../../components/ui/Notice';
import { IconExternalLink, IconSettings } from '../../../components/ui/Icons';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';

export interface PublicContact {
  email: string;
  phone: string;
  addressAr?: string | null;
  addressEn?: string | null;
  version: number;
}

export function SupportSettings(): JSX.Element {
  const { user, status } = useAuth();
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = <T,>(a: T, e: T): T => (ar ? a : e);
  const [contact, setContact] = useState<PublicContact | null>(null);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [addressAr, setAddressAr] = useState('');
  const [addressEn, setAddressEn] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const confirmLeave = useUnsavedChanges(
    !!contact &&
      (email !== contact.email ||
        phone !== contact.phone ||
        addressAr !== (contact.addressAr ?? '') ||
        addressEn !== (contact.addressEn ?? '')),
    label('في تعديلات على بيانات الدعم لسه ما اتحفظتش. متأكد إنك عايز تخرج من غير حفظ؟', 'Support changes are unsaved. Discard this edit?'),
  );

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    let active = true;
    setLoading(true);
    setError('');
    void apiFetch<{ data: { contact: PublicContact | null } }>('/support/contact')
      .then((r) => {
        if (!active) return;
        const next = r.data.contact ?? { email: '', phone: '', addressAr: '', addressEn: '', version: 0 };
        setContact(next);
        setEmail(next.email);
        setPhone(next.phone);
        setAddressAr(next.addressAr ?? '');
        setAddressEn(next.addressEn ?? '');
      })
      .catch(() => {
        if (active) setError('load');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role, retry]);

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || !contact || !event.currentTarget.reportValidity()) return;
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const result = await apiFetch<{ data: { contact: PublicContact } }>('/support/contact', {
        method: 'PUT',
        body: { email, phone, addressAr, addressEn, version: contact.version },
      });
      setContact(result.data.contact);
      setEmail(result.data.contact.email);
      setPhone(result.data.contact.phone);
      setAddressAr(result.data.contact.addressAr ?? '');
      setAddressEn(result.data.contact.addressEn ?? '');
      setSaved(true);
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'OFFER_CHANGED' ? 'conflict' : 'save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <Card className="mx-auto max-w-2xl rounded-2xl border-border bg-surface !p-5 sm:!p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
              <div className="flex items-center gap-3">
                <span
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
                  aria-hidden="true"
                >
                  <IconSettings size={20} />
                </span>
                <div>
                  <h1 className="section-title text-ink">
                    {label('بيانات تواصل الدعم', 'Support contact settings')}
                  </h1>
                  <p className="mt-1 text-sm text-muted">
                    {label(
                      'تظهر هذه البيانات لجميع المستخدمين في صفحة المساعدة. يمكنك تحديثها هنا فورًا دون إعادة بناء الموقع.',
                      'These details appear publicly on the help page. Change them here without rebuilding the website.',
                    )}
                  </p>
                </div>
              </div>
              <a
                href="#/support"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control border border-border bg-field px-3.5 text-sm font-bold text-ink no-underline transition-colors hover:border-admin-border hover:bg-admin-selected hover:text-admin"
              >
                <span>{label('عرض صفحة المساعدة', 'View help page')}</span>
                <IconExternalLink size={15} />
              </a>
            </div>

            {status === 'loading' ? (
              <div className="mt-4">
                <Loading text={label('جاري التحميل…', 'Loading…')} />
              </div>
            ) : user?.role !== 'ADMIN' ? (
              <div className="mt-4">
                <Notice kind="error">{label('متاح لحسابات الإدارة فقط', 'ADMIN only')}</Notice>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                {error ? (
                  <Notice kind="error">
                    {error === 'conflict'
                      ? label(
                          'في مشرف تاني عدّل البيانات دي. حدّث الصفحة الأول قبل ما تحفظ.',
                          'Another admin changed these details. Reload before saving.',
                        )
                      : error === 'load'
                        ? label(
                            'ما قدرناش نحمّل بيانات الدعم دلوقتي. جرّب تاني.',
                            'Could not load support details. Please retry.',
                          )
                        : label(
                            'ما قدرناش نحفظ البيانات. اتأكد من البريد الإلكتروني ورقم الموبايل وجرّب تاني.',
                            'Could not save. Check the email and phone number and retry.',
                          )}
                  </Notice>
                ) : null}
                {saved ? (
                  <Notice kind="success">{label('تم حفظ بيانات الدعم بنجاح.', 'Support details saved.')}</Notice>
                ) : null}
                {!saved && contact && !contact.email && !contact.phone ? (
                  <Notice kind="info">
                    {label(
                      'لا توجد بيانات تواصل محفوظة بعد. ستظهر أول بيانات تحفظها في صفحة المساعدة.',
                      'No public support contacts are saved yet. The first details you save will appear on the help page.',
                    )}
                  </Notice>
                ) : null}

                {loading ? (
                  <Loading text={label('جاري التحميل…', 'Loading…')} />
                ) : contact ? (
                  <form onSubmit={(e) => void save(e)} data-testid="support-settings">
                    <fieldset disabled={busy} className="space-y-4">
                      <Field id="support-email" label={label('البريد الإلكتروني للدعم', 'Support email')}>
                        <input
                          id="support-email"
                          type="email"
                          required
                          maxLength={254}
                          dir="ltr"
                          placeholder="name@example.com"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            setSaved(false);
                          }}
                          className={textInputClassName(false)}
                        />
                      </Field>
                      <Field
                        id="support-phone"
                        label={label('رقم موبايل الدعم', 'Support phone')}
                        hint={label(
                          <>
                            يمكنك إدخال الرقم المصري بالصيغة المحلية (<bdi>010</bdi>) أو بصيغة كود الدولة (<bdi>+20</bdi>).
                          </> as ReactNode,
                          'Egyptian numbers accept local (010) or international (+20) format.',
                        )}
                      >
                        <input
                          id="support-phone"
                          type="tel"
                          required
                          maxLength={40}
                          dir="ltr"
                          placeholder="010xxxxxxxx"
                          value={phone}
                          onChange={(e) => {
                            setPhone(e.target.value);
                            setSaved(false);
                          }}
                          className={textInputClassName(false)}
                        />
                      </Field>
                      <Field
                        id="support-address-ar"
                        label={label('العنوان في مصر (بالعربية)', 'Address in Egypt (Arabic)')}
                        hint={label(
                          'مطلوب لتفعيل بوابات الدفع في مصر (مثل XPay). يظهر علنًا في صفحة المساعدة.',
                          'Required for Egyptian payment gateways (e.g. XPay). Shown publicly on the help page.',
                        )}
                      >
                        <input
                          id="support-address-ar"
                          type="text"
                          maxLength={300}
                          dir="rtl"
                          placeholder="مثال: القاهرة، مصر"
                          value={addressAr}
                          onChange={(e) => {
                            setAddressAr(e.target.value);
                            setSaved(false);
                          }}
                          className={textInputClassName(false)}
                        />
                      </Field>
                      <Field
                        id="support-address-en"
                        label={label('العنوان في مصر (بالإنجليزية)', 'Address in Egypt (English)')}
                      >
                        <input
                          id="support-address-en"
                          type="text"
                          maxLength={300}
                          dir="ltr"
                          placeholder="e.g. Cairo, Egypt"
                          value={addressEn}
                          onChange={(e) => {
                            setAddressEn(e.target.value);
                            setSaved(false);
                          }}
                          className={textInputClassName(false)}
                        />
                      </Field>
                      <FormActions align="start">
                        <Button type="submit" variant="admin" disabled={busy} className="w-full sm:w-auto">
                          {label('حفظ بيانات الدعم', 'Save support details')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          className="w-full sm:w-auto"
                          disabled={busy || loading}
                          onClick={() => {
                            void confirmLeave().then((ok) => {
                              if (ok) {
                                setSaved(false);
                                setRetry((n) => n + 1);
                              }
                            });
                          }}
                        >
                          {label('إعادة تحميل البيانات', 'Reload details')}
                        </Button>
                      </FormActions>
                    </fieldset>
                  </form>
                ) : (
                  <FormActions align="start">
                    <Button
                      variant="secondary"
                      className="w-full sm:w-auto"
                      disabled={busy || loading}
                      onClick={() => {
                        void confirmLeave().then((ok) => {
                          if (ok) {
                            setSaved(false);
                            setRetry((n) => n + 1);
                          }
                        });
                      }}
                    >
                      {label('إعادة تحميل البيانات', 'Reload details')}
                    </Button>
                  </FormActions>
                )}
              </div>
            )}
          </Card>
        </Container>
      </section>
    </main>
  );
}
