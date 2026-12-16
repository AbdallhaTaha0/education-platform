import { useEffect, useState } from 'react';
import { useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Card, Container } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { FormActions } from '../../components/ui/FormActions';
import { Notice } from '../../components/ui/Notice';
import { Field, adornedInputClassName, textInputClassName } from '../../components/ui/Field';
import { IconCheck, IconClock, IconSearch, IconSettings } from '../../components/ui/Icons';
import { assessmentApi, errorLabel } from './api';
import type { Quota } from '../ide/types';
import { Pagination, type PageInfo } from '../../components/ui/Pagination';

export function AdminQuotaPage(): JSX.Element {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pagination, setPagination] = useState<PageInfo>({ page: 1, pageSize: 10, total: 0 });
  const { user } = useAuth();
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string): string => (ar ? a : e);
  const [success, setSuccess] = useState('');
  const [selectedName, setSelectedName] = useState('');
  const [selectedEmail, setSelectedEmail] = useState('');
  const [search, setSearch] = useState('');
  const [students, setStudents] = useState<Array<{ id: string; displayName: string; email: string }>>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState('');
  const [quota, setQuota] = useState<Quota | null>(null);
  const [limit, setLimit] = useState('50');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    let active = true;
    const timer = setTimeout(() => {
      void assessmentApi<{ students: typeof students; pagination: PageInfo }>(
        `/admin/assessments/students?q=${encodeURIComponent(search)}&page=${page}&pageSize=${pageSize}`,
      )
        .then((r) => {
          if (active) {
            setStudents(r.students);
            setPagination(r.pagination);
            setPage(r.pagination.page);
            setLoaded(true);
          }
        })
        .catch((e) => {
          if (active) {
            setError(errorLabel(e, ar));
            setLoaded(true);
          }
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, user?.role, ar, page, pageSize]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    setQuota(null);
    void assessmentApi<Quota>(`/admin/assessments/students/${selected}/quota`)
      .then((q) => {
        if (active) {
          setQuota(q);
          setLimit(String(q.limit));
        }
      })
      .catch((e) => {
        if (active) setError(errorLabel(e, ar));
      });
    return () => {
      active = false;
    };
  }, [selected, ar]);

  async function adjust(action: 'LIMIT' | 'RESET', amount: number | null): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const current = await assessmentApi<Quota>(
        `/admin/assessments/students/${selected}/quota`,
        'POST',
        { action, limit: amount, idempotencyKey: crypto.randomUUID() },
      );
      setQuota(current);
      setLimit(String(current.limit));
      setSuccess(
        action === 'RESET'
          ? label(
              'تم تجديد الرصيد. تبدأ الآن فترة تجديد متكررة كل 24 ساعة.',
              'Allowance reset. Recurring 24-hour windows start now.',
            )
          : amount === null
            ? label('تمت استعادة الحد الافتراضي (50).', 'Default limit of 50 restored.')
            : label('تم حفظ الرصيد اليومي للطالب.', 'Student limit saved.'),
      );
    } catch (e) {
      setError(errorLabel(e, ar));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <div className="flex items-center gap-3 border-b border-border/70 pb-4">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
              aria-hidden="true"
            >
              <IconSettings size={20} />
            </span>
            <h1 className="page-title text-ink">{label('إدارة رصيد التدريب', 'Practice allowances')}</h1>
          </div>

          {user?.role !== 'ADMIN' ? (
            <div className="mt-4">
              <Notice kind="error" inline>
                {label('متاح لحسابات الإدارة فقط', 'Administrators only')}
              </Notice>
            </div>
          ) : (
            <div className="mt-5 space-y-5">
              {error ? <Notice kind="error">{error}</Notice> : null}
              {success ? <Notice kind="success">{success}</Notice> : null}

              <div className="rounded-2xl border border-border bg-surface p-4">
                <Field
                  id="student-search"
                  label={label('ابحث عن طالب', 'Find a student')}
                  startAdornment={<IconSearch size={16} />}
                  className="!mb-0"
                >
                  <input
                    id="student-search"
                    className={adornedInputClassName()}
                    placeholder={label('ابحث بالاسم أو البريد الإلكتروني', 'Search by name or email')}
                    value={search}
                    maxLength={100}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </Field>
              </div>

              {loaded && students.length === 0 ? (
                <Card className="rounded-2xl border-dashed border-border bg-surface/60 !p-6 text-center">
                  <p className="text-base font-bold text-ink">
                    {search.trim()
                      ? label('لا يوجد طلاب مطابقون للبحث.', 'No matching students found.')
                      : label('لا يوجد طلاب بعد.', 'No students yet.')}
                  </p>
                  <p className="mt-1.5 text-sm text-muted">
                    {search.trim()
                      ? label(
                          'جرّب البحث باسم آخر أو بريد إلكتروني مختلف، أو امسح البحث.',
                          'Try searching by another name or email, or clear the search.',
                        )
                      : label(
                          'سيظهر الطلاب هنا بمجرد تسجيلهم في المنصة.',
                          'Students will appear here once they register on the platform.',
                        )}
                  </p>
                  {search.trim() ? (
                    <div className="mt-4 flex justify-center">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSearch('');
                          setPage(1);
                        }}
                      >
                        {label('مسح البحث', 'Clear search')}
                      </Button>
                    </div>
                  ) : null}
                </Card>
              ) : (
                <div className="grid items-start gap-5 md:grid-cols-2">
                  <ul className="space-y-2">
                    {students.map((s) => {
                      const active = selected === s.id;
                      return (
                        <li key={s.id}>
                          <Button
                            unstyled
                            className={`min-h-[48px] w-full rounded-control border p-3.5 text-start transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
                              active
                                ? 'border-admin bg-admin-selected text-ink'
                                : 'border-border bg-surface text-ink hover:border-admin-border'
                            }`}
                            disabled={busy}
                            onClick={() => {
                              setSelected(s.id);
                              setSelectedName(s.displayName);
                              setSelectedEmail(s.email);
                              setSuccess('');
                            }}
                          >
                            <span className="block font-bold text-ink">{s.displayName}</span>
                            <span dir="ltr" className="block font-mono text-xs text-muted">
                              {s.email}
                            </span>
                          </Button>
                        </li>
                      );
                    })}
                  </ul>

                  {quota ? (
                    <Card tone="admin" className="rounded-2xl !p-5 md:sticky md:top-24">
                      <h2 className="break-words text-lg font-extrabold text-ink">{selectedName}</h2>
                      {selectedEmail ? (
                        <p dir="ltr" className="mb-3 break-all font-mono text-xs text-muted">
                          {selectedEmail}
                        </p>
                      ) : null}
                      <dl className="mb-4 grid gap-2 rounded-xl border border-border bg-field/60 p-3.5 text-sm tabular-nums sm:grid-cols-2">
                        <div>
                          <dt className="text-xs font-semibold text-muted">{label('المتبقي', 'Remaining')}</dt>
                          <dd className="mt-0.5 text-lg font-extrabold text-admin">
                            <span dir="ltr" className="inline-block">
                              {quota.remaining}/{quota.limit}
                            </span>
                          </dd>
                        </div>
                      <div>
                        <dt className="text-xs font-semibold text-muted">{label('موعد التجديد', 'Reset time')}</dt>
                        <dd className="mt-0.5 inline-flex items-center gap-1.5 font-semibold text-ink">
                          <IconClock size={13} className="shrink-0" />
                          <span dir={ar ? 'rtl' : 'ltr'} className="inline-block">
                            {new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                              timeZone: 'Africa/Cairo',
                            }).format(new Date(quota.nextResetAt))}
                          </span>
                          <span className="text-xs font-normal text-muted">
                            {label('(القاهرة)', '(Cairo)')}
                          </span>
                        </dd>
                      </div>
                    </dl>
                    <Field
                      id="quota-limit"
                      label={label('الرصيد اليومي لهذا الطالب', 'This student’s daily allowance')}
                      className="!mb-0"
                    >
                      <input
                        id="quota-limit"
                        type="number"
                        dir="ltr"
                        min="0"
                        max="2147483647"
                        className={`${textInputClassName(false)} tabular-nums`}
                        value={limit}
                        onChange={(e) => setLimit(e.target.value)}
                      />
                    </Field>
                    <FormActions className="mt-3">
                      <Button
                        variant="admin"
                        disabled={
                          busy ||
                          !limit.trim() ||
                          !Number.isSafeInteger(Number(limit)) ||
                          Number(limit) < 0 ||
                          Number(limit) > 2147483647
                        }
                        disabledReason={
                          busy
                            ? undefined
                            : {
                                ar: 'أدخل رقمًا صحيحًا من 0 إلى 2147483647 لحفظ الرصيد.',
                                en: 'Enter a whole number from 0 to 2147483647 to save the allowance.',
                              }
                        }
                        onClick={() => void adjust('LIMIT', Number(limit))}
                      >
                        <IconCheck size={16} />
                        <span>{label('حفظ الرصيد', 'Save limit')}</span>
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void adjust('LIMIT', null)}
                      >
                        {label('استعادة الافتراضي (50)', 'Restore default (50)')}
                      </Button>
                    </FormActions>

                    <div className="mt-5 rounded-xl border border-pending-fg/35 bg-pending-bg/25 p-3.5">
                      <p className="text-xs font-semibold leading-relaxed text-ink/85 sm:text-sm">
                        {label(
                          'التجديد اليدوي يبدأ فترات متكررة كل 24 ساعة فورًا، ولا يغيّر اشتراك الطالب.',
                          'A manual reset starts recurring 24-hour windows immediately. It does not change the student’s subscription.',
                        )}
                      </p>
                      <div className="mt-3">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="!border-pending-fg/50 !text-pending-fg hover:!bg-pending-bg"
                          disabled={busy}
                          onClick={() => void adjust('RESET', null)}
                        >
                          {label('تجديد الرصيد الآن', 'Reset allowance now')}
                        </Button>
                      </div>
                    </div>
                  </Card>
                ) : null}
              </div>
              )}

              {pagination.total > pagination.pageSize ? (
                <Pagination
                  {...pagination}
                  id="practice-students"
                  disabled={busy}
                  onPage={setPage}
                  onSize={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                />
              ) : null}
            </div>
          )}
        </Container>
      </section>
    </main>
  );
}
