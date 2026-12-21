import { useEffect, useState } from 'react';
import { apiFetch, apiResponse, useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { Card, Container } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { EmptyState, Notice } from '../../../components/ui/Notice';
import { StudentDirectorySkeleton } from '../../../components/ui/Skeletons';
import { Field, adornedInputClassName, textInputClassName } from '../../../components/ui/Field';
import {
  IconArrowEnd,
  IconArrowStart,
  IconClock,
  IconExternalLink,
  IconLock,
  IconSearch,
  IconUser,
  IconUsers,
} from '../../../components/ui/Icons';
import { AdminStudentDevices } from '../../learning/devices/AdminStudentDevices';
import { AdminPasswordResetDialog } from '../components/AdminPasswordResetDialog';
import {
  AdminParentReportLinksDialog,
  AdminWalletAdjustDialog,
} from '../components/AdminStudentExtras';
import { StudentProfileForm } from '../components/StudentProfileForm';
import { useCodingIde } from '../../../features';

interface StudentRow {
  id: string;
  displayName: string;
  email: string;
  phone?: string;
  createdAt: string;
  disabledAt?: string | null;
  disabledReason?: string | null;
}

interface StudentSubscriptionRow {
  id: string;
  courseId: string;
  courseTitleAr: string | null;
  courseTitleEn: string | null;
  packagePurchaseId: string | null;
  packageDerived: boolean;
  startsAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  state: 'ACTIVE' | 'EXPIRED' | 'SCHEDULED' | 'REVOKED';
}

interface StudentWalletPayload {
  readOnly: true;
  balancePiastres: number;
  ledgerBalancePiastres: number;
  matches: boolean;
  updatedAt: string | null;
  entries: Array<{
    id: string;
    amountPiastres: number;
    entryType: string;
    refType: string;
    refId: string;
    createdAt: string;
  }>;
  purchases: Array<{
    id: string;
    courseId: string;
    pricePiastres: number;
    accessMode: string;
    durationDays: number | null;
    createdAt: string;
  }>;
  packagePurchases: Array<{
    id: string;
    titleAr: string;
    titleEn: string;
    pricePiastres: number;
    endsAt: string;
    createdAt: string;
  }>;
}

interface Page {
  students: StudentRow[];
  nextCursor: string | null;
}

function formatMoney(piastres: number, ar: boolean): string {
  const formatted = new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(piastres / 100);
  return ar ? `${formatted} ج.م` : `${formatted} EGP`;
}

export function StudentDirectoryPage(): JSX.Element {
  const codingEnabled = useCodingIde();
  const { user } = useAuth();
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [profileStudent, setProfileStudent] = useState<string | null>(null);
  const [grantStudent, setGrantStudent] = useState<string | null>(null);
  const [grantCourses, setGrantCourses] = useState<Array<{ id: string; titleAr: string; titleEn: string }>>([]);
  const [grantCourseId, setGrantCourseId] = useState('');
  const [grantDays, setGrantDays] = useState('30');
  const [grantReason, setGrantReason] = useState('');
  const [grantBusy, setGrantBusy] = useState(false);
  const [grantNotice, setGrantNotice] = useState<Record<string, string>>({});
  const [parentStatus, setParentStatus] = useState<Record<string, string>>({});
  const [parentBusy, setParentBusy] = useState<string | null>(null);
  const [resetStudent, setResetStudent] = useState<{ id: string; displayName: string; email: string } | null>(null);
  const [parentLinksStudent, setParentLinksStudent] = useState<{ id: string; displayName: string } | null>(null);
  const [adjustWalletStudent, setAdjustWalletStudent] = useState<{ id: string; displayName: string } | null>(null);
  const [confirmSwitchStudentId, setConfirmSwitchStudentId] = useState<string | null>(null);
  const [statusStudent, setStatusStudent] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusNotice, setStatusNotice] = useState<Record<string, string>>({});
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');

  // Read-only wallet inspection (OD-2=A)
  const [walletStudent, setWalletStudent] = useState<string | null>(null);
  const [walletData, setWalletData] = useState<StudentWalletPayload | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState('');

  // Student subscriptions management (OD-12=A + owner removal rule)
  const [subsData, setSubsData] = useState<StudentSubscriptionRow[]>([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsActionId, setSubsActionId] = useState<string | null>(null);
  const [subsActionMode, setSubsActionMode] = useState<'shorten' | 'revoke' | null>(null);
  const [subsExpiryInput, setSubsExpiryInput] = useState('');
  const [subsReasonInput, setSubsReasonInput] = useState('');
  const [subsBusy, setSubsBusy] = useState(false);

  async function submitAccountStatus(studentId: string, disabled: boolean): Promise<void> {
    if (statusBusy) return;
    setStatusBusy(true);
    setStatusNotice((old) => ({ ...old, [studentId]: '' }));
    try {
      const res = await apiFetch<{
        data: { student: { id: string; disabledAt: string | null; disabledReason: string | null } };
      }>(`/admin/students/${studentId}/status`, {
        method: 'PATCH',
        retryOnAuth: true,
        body: {
          disabled,
          ...(disabled && statusReason.trim() ? { reason: statusReason.trim() } : {}),
        },
      });
      setData((old) =>
        old
          ? {
              ...old,
              students: old.students.map((st) =>
                st.id === studentId
                  ? {
                      ...st,
                      disabledAt: res.data.student.disabledAt,
                      disabledReason: res.data.student.disabledReason,
                    }
                  : st,
              ),
            }
          : old,
      );
      setStatusStudent(null);
      setStatusReason('');
      setStatusNotice((old) => ({
        ...old,
        [studentId]: disabled
          ? ar
            ? 'تم تجميد حساب الطالب وإنهاء جلساته النشطة فورًا.'
            : 'Student account frozen and active sessions terminated.'
          : ar
            ? 'تمت إعادة تفعيل حساب الطالب بنجاح.'
            : 'Student account re-enabled.',
      }));
    } catch {
      setStatusNotice((old) => ({
        ...old,
        [studentId]: ar
          ? 'تعذّر تحديث حالة الحساب حاليًا. حاول مرة أخرى.'
          : 'Could not update account status right now. Please retry.',
      }));
    } finally {
      setStatusBusy(false);
    }
  }

  useEffect(() => {
    if (!grantStudent) return;
    if (grantCourses.length === 0) {
      void apiFetch<{ data: { courses: Array<{ id: string; titleAr: string; titleEn: string }> } }>(
        '/admin/catalog/courses?page=1&pageSize=100',
        { retryOnAuth: true },
      )
        .then((res) => setGrantCourses(res.data.courses ?? []))
        .catch(() => undefined);
    }
    void loadStudentSubscriptions(grantStudent);
  }, [grantStudent, grantCourses.length]);

  async function loadStudentSubscriptions(studentId: string): Promise<void> {
    setSubsLoading(true);
    try {
      const res = await apiFetch<{ data: { subscriptions: StudentSubscriptionRow[] } }>(
        `/admin/ops/students/${studentId}/subscriptions`,
        { retryOnAuth: true },
      );
      setSubsData(res.data.subscriptions ?? []);
    } catch {
      setSubsData([]);
    } finally {
      setSubsLoading(false);
    }
  }

  async function loadStudentWallet(studentId: string): Promise<void> {
    setWalletLoading(true);
    setWalletError('');
    setWalletData(null);
    try {
      const res = await apiFetch<{ data: StudentWalletPayload }>(
        `/admin/students/${studentId}/wallet`,
        { retryOnAuth: true },
      );
      setWalletData(res.data);
    } catch {
      setWalletError(
        ar ? 'تعذّر تحميل بيانات المحفظة الآن. حاول مرة أخرى.' : 'Could not load wallet details right now.',
      );
    } finally {
      setWalletLoading(false);
    }
  }

  async function submitSubscriptionUpdate(studentId: string, sub: StudentSubscriptionRow): Promise<void> {
    if (subsBusy || !subsReasonInput.trim()) return;
    setSubsBusy(true);
    setGrantNotice((old) => ({ ...old, [studentId]: '' }));
    try {
      if (subsActionMode === 'revoke') {
        await apiFetch(`/admin/ops/subscriptions/${sub.id}/revoke`, {
          method: 'POST',
          retryOnAuth: true,
          body: { reason: subsReasonInput.trim() },
        });
        setGrantNotice((old) => ({
          ...old,
          [studentId]: ar
            ? 'تمت إزالة الاشتراك وإخفاء الكورس من لوحة الطالب.'
            : 'Access removed and hidden from the student dashboard.',
        }));
      } else {
        const nextExpiry = subsExpiryInput.trim() ? `${subsExpiryInput.trim()}T23:59:59.000Z` : null;
        await apiFetch(`/admin/ops/subscriptions/${sub.id}`, {
          method: 'PATCH',
          retryOnAuth: true,
          body: { expiresAt: nextExpiry, reason: subsReasonInput.trim() },
        });
        setGrantNotice((old) => ({
          ...old,
          [studentId]: ar ? 'تم تحديث تاريخ انتهاء الاشتراك بنجاح.' : 'Subscription expiry updated.',
        }));
      }
      setSubsActionId(null);
      setSubsActionMode(null);
      setSubsExpiryInput('');
      setSubsReasonInput('');
      await loadStudentSubscriptions(studentId);
    } catch {
      setGrantNotice((old) => ({
        ...old,
        [studentId]: ar
          ? 'تعذّر تنفيذ الإجراء على الاشتراك. تأكد من البيانات وحاول مرة أخرى.'
          : 'Could not update subscription. Please check inputs and retry.',
      }));
    } finally {
      setSubsBusy(false);
    }
  }

  async function submitGrant(studentId: string): Promise<void> {
    if (grantBusy || !grantCourseId || !grantReason.trim()) return;
    setGrantBusy(true);
    setGrantNotice((old) => ({ ...old, [studentId]: '' }));
    try {
      await apiFetch(`/admin/ops/students/${studentId}/grant-access`, {
        method: 'POST',
        retryOnAuth: true,
        body: {
          courseId: grantCourseId,
          days: grantDays.trim() ? Number(grantDays) : null,
          reason: grantReason.trim(),
        },
      });
      setGrantReason('');
      setGrantNotice((old) => ({
        ...old,
        [studentId]: ar ? 'تم منح أو تمديد الاشتراك بنجاح.' : 'Access granted or extended.',
      }));
      await loadStudentSubscriptions(studentId);
    } catch {
      setGrantNotice((old) => ({
        ...old,
        [studentId]: ar ? 'تعذر منح الاشتراك. تأكد من البيانات وجرّب تاني.' : 'Failed to grant access.',
      }));
    } finally {
      setGrantBusy(false);
    }
  }
  const cursor = cursors[cursors.length - 1];
  const number = (value: number): string => new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB').format(value);

  async function exportCsv(): Promise<void> {
    if (exportBusy) return;
    setExportBusy(true);
    setExportError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      const res = await apiResponse(`/admin/ops/exports/students?${params.toString()}`, {
        retryOnAuth: true,
        headers: { Accept: 'text/csv' },
      });
      if (!res.ok) throw new Error('export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `fayq-students-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      setExportError(ar ? 'تعذّر تصدير ملف CSV الآن.' : 'Could not export CSV right now.');
    } finally {
      setExportBusy(false);
    }
  }

  async function openParentWhatsApp(student: { id: string; displayName: string }): Promise<void> {
    if (parentBusy) return;
    setParentBusy(student.id);
    setParentStatus((old) => ({ ...old, [student.id]: '' }));
    try {
      const res = await apiFetch<{ data: { parentPhone?: string | null } }>(
        `/admin/students/${student.id}/profile`,
      );
      const rawPhone = res.data.parentPhone?.trim() ?? '';
      if (!rawPhone) {
        setParentStatus((old) => ({
          ...old,
          [student.id]: ar
            ? 'رقم ولي الأمر مش مسجّل للطالب ده — افتح «بيانات الطالب» لإضافته.'
            : 'No parent phone recorded — open Student details to add it.',
        }));
        return;
      }
      const digits = rawPhone.replace(/\D/g, '');
      const e164 = digits.startsWith('0') ? `20${digits.slice(1)}` : digits;
      const text = ar
        ? `السلام عليكم ولي أمر الطالب ${student.displayName}، معكم فريق منصة FAYQ لمتابعة مستوى الطالب الدراسي.`
        : `Hello parent of ${student.displayName}, reaching out from FAYQ Education Platform regarding your student's progress.`;
      window.open(`https://wa.me/${e164}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } catch {
      setParentStatus((old) => ({
        ...old,
        [student.id]: ar
          ? 'تعذر قراءة رقم ولي الأمر دلوقتي. جرّب تاني.'
          : 'Could not load parent phone right now. Please retry.',
      }));
    } finally {
      setParentBusy(null);
    }
  }

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    let active = true;
    setData(null);
    setError(false);
    const timer = setTimeout(() => {
      void apiFetch<{ data: Page }>(
        `/admin/students?limit=10&q=${encodeURIComponent(search)}&status=${statusFilter}${
          cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
        }`,
      )
        .then((r) => {
          if (active) setData(r.data);
        })
        .catch(() => {
          if (active) setError(true);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, statusFilter, cursor, retry, user?.role]);

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-5">
            <div className="flex items-center gap-3">
              <span
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin"
                aria-hidden="true"
              >
                <IconUsers size={20} />
              </span>
              <div>
                <h1 className="page-title text-ink">{ar ? 'دليل الطلاب' : 'Student directory'}</h1>
                <p className="mt-1 text-sm text-muted">
                  {ar
                    ? 'ابحث عن أي طالب وراجع بياناته والأجهزة المسجّلة على حسابه.'
                    : 'Search students and inspect registered devices or student details.'}
                </p>
              </div>
            </div>
            {user?.role === 'ADMIN' ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="students-export-csv"
                disabled={exportBusy}
                onClick={() => void exportCsv()}
              >
                <span>
                  {exportBusy
                    ? ar ? 'جاري التصدير…' : 'Exporting…'
                    : ar ? 'تصدير CSV (السيرفر)' : 'Export CSV (Excel)'}
                </span>
              </Button>
            ) : null}
          </div>
          {exportError ? (
            <div className="mt-3">
              <Notice kind="error">{exportError}</Notice>
            </div>
          ) : null}

          {user?.role !== 'ADMIN' ? (
            <div className="mt-5">
              <Notice kind="error">{ar ? 'متاح لحسابات الإدارة فقط' : 'ADMIN only'}</Notice>
            </div>
          ) : (
            <>
              <div className="my-5 rounded-2xl border border-border bg-surface p-4">
                <Field
                  id="student-directory-search"
                  label={
                    ar
                      ? 'ابحث بالاسم أو البريد الإلكتروني أو رقم الهاتف'
                      : 'Search by name, email, or phone'
                  }
                  startAdornment={<IconSearch size={18} />}
                  className="!mb-0"
                >
                  <input
                    id="student-directory-search"
                    maxLength={100}
                    placeholder={ar ? 'مثال: أحمد أو 010…' : 'e.g. Ahmed or 010…'}
                    className={adornedInputClassName()}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setCursors([null]);
                    }}
                  />
                </Field>
                <div
                  className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3"
                  role="group"
                  aria-label={ar ? 'تصفية حسب حالة الحساب' : 'Filter by account status'}
                >
                  {(
                    [
                      ['all', ar ? 'الكل' : 'All'],
                      ['active', ar ? 'الحسابات النشطة' : 'Active'],
                      ['disabled', ar ? 'الحسابات المجمّدة' : 'Frozen'],
                    ] as const
                  ).map(([value, label]) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={statusFilter === value ? 'admin' : 'secondary'}
                      aria-pressed={statusFilter === value}
                      onClick={() => {
                        setStatusFilter(value);
                        setCursors([null]);
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              {error ? (
                <div className="mt-4 space-y-3">
                  <Notice kind="error">{ar ? 'ما قدرناش نحمّل قائمة الطلاب دلوقتي.' : 'Could not load students.'}</Notice>
                  <Button variant="secondary" onClick={() => setRetry((v) => v + 1)}>
                    {ar ? 'إعادة المحاولة' : 'Retry'}
                  </Button>
                </div>
              ) : !data ? (
                <StudentDirectorySkeleton label={ar ? 'جاري التحميل…' : 'Loading…'} />
              ) : (
                <>
                  <p className="inline-flex flex-wrap items-center gap-x-2 text-sm font-semibold text-muted tabular-nums">
                    <bdi>
                      {ar ? 'صفحة' : 'Page'} {number(cursors.length)}
                    </bdi>
                    <span aria-hidden="true" className="text-border-strong">|</span>
                    <bdi>
                      {number(data.students.length)} {ar ? 'طالب' : 'students'}
                    </bdi>
                  </p>

                  {!data.students.length ? (
                    <div className="mt-4">
                      <EmptyState
                        text={
                          search.trim()
                            ? ar
                              ? 'لا يوجد طلاب مطابقون لهذا البحث. جرّب اسمًا أو بريدًا إلكترونيًا آخر.'
                              : 'No students match this search. Try another name or email.'
                            : ar
                              ? 'لا يوجد طلاب مسجلون بعد.'
                              : 'No students are registered yet.'
                        }
                        action={
                          search.trim() ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setSearch('');
                                setCursors([null]);
                              }}
                            >
                              <span>{ar ? 'مسح البحث' : 'Clear search'}</span>
                            </Button>
                          ) : undefined
                        }
                      />
                    </div>
                  ) : (
                    <ul className="my-4 grid items-start gap-4 md:grid-cols-2">
                      {data.students.map((s) => {
                        const devicesOpen = selected === s.id;
                        const profileOpen = profileStudent === s.id;
                        const statusOpen = statusStudent === s.id;
                        const isFrozen = Boolean(s.disabledAt);
                        return (
                          <li key={s.id}>
                            <Card
                              className={`flex flex-col gap-3 rounded-2xl !p-5 transition-colors ${
                                isFrozen
                                  ? 'border-error-fg/50 bg-error-bg/20'
                                  : devicesOpen || profileOpen || statusOpen
                                    ? 'border-admin-border bg-admin-surface'
                                    : 'border-border bg-surface hover:border-border-strong'
                              }`}
                            >
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-lg font-extrabold text-ink">{s.displayName}</h2>
                                    {isFrozen ? (
                                      <span
                                        data-testid={`student-frozen-badge-${s.id}`}
                                        className="inline-flex items-center gap-1 rounded-full border border-error-fg/50 bg-error-bg px-2.5 py-0.5 text-xs font-bold text-error-fg"
                                      >
                                        <IconLock size={12} />
                                        <span>{ar ? 'حساب مجمّد' : 'Frozen'}</span>
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="mt-0.5 text-start font-mono text-xs text-muted sm:text-sm">
                                    <span dir="ltr" className="break-all">{s.email}</span>
                                  </p>
                                  {s.phone ? (
                                    <p className="mt-0.5 text-start font-mono text-xs text-muted">
                                      <span dir="ltr">{s.phone}</span>
                                    </p>
                                  ) : null}
                                  {isFrozen && s.disabledReason ? (
                                    <p className="mt-1.5 text-xs font-semibold text-error-fg">
                                      {ar ? `السبب: ${s.disabledReason}` : `Reason: ${s.disabledReason}`}
                                    </p>
                                  ) : null}
                                </div>
                                <span className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border border-border bg-field px-2.5 py-1 text-xs font-semibold tabular-nums text-muted">
                                  <IconClock size={13} />
                                  <span>{ar ? 'انضم:' : 'Joined:'}</span>
                                  <span>{new Date(s.createdAt).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-GB')}</span>
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-2 border-t border-border/70 pt-3 sm:flex sm:flex-wrap sm:items-center">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={profileOpen ? 'admin' : 'primary'}
                                  className="col-span-2 sm:col-span-1"
                                  aria-expanded={profileOpen}
                                  onClick={() => {
                                    if (document.querySelector('[data-testid=student-profile-form][data-dirty=true]')) {
                                      setConfirmSwitchStudentId(s.id);
                                      return;
                                    }
                                    setProfileStudent((v) => (v === s.id ? null : s.id));
                                    setSelected(null);
                                    setGrantStudent(null);
                                  }}
                                >
                                  <IconUser size={15} />
                                  <span>{ar ? 'بيانات الطالب' : 'Student details'}</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={devicesOpen ? 'admin' : 'secondary'}
                                  aria-expanded={devicesOpen}
                                  onClick={() => {
                                    setSelected((v) => (v === s.id ? null : s.id));
                                    setProfileStudent(null);
                                    setGrantStudent(null);
                                  }}
                                >
                                  <span>{ar ? 'الأجهزة المسجّلة' : 'Devices'}</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={grantStudent === s.id ? 'admin' : 'secondary'}
                                  data-testid={`student-grant-btn-${s.id}`}
                                  onClick={() => {
                                    setGrantCourseId('');
                                    setGrantDays('30');
                                    setGrantReason('');
                                    setSubsActionId(null);
                                    setSubsActionMode(null);
                                    setProfileStudent(null);
                                    setSelected(null);
                                    setWalletStudent(null);
                                    setGrantStudent((v) => (v === s.id ? null : s.id));
                                  }}
                                >
                                  <span>{ar ? 'الاشتراكات والمنح' : 'Access & grants'}</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={walletStudent === s.id ? 'admin' : 'secondary'}
                                  data-testid={`student-wallet-btn-${s.id}`}
                                  aria-expanded={walletStudent === s.id}
                                  onClick={() => {
                                    const opening = walletStudent !== s.id;
                                    setProfileStudent(null);
                                    setSelected(null);
                                    setGrantStudent(null);
                                    setStatusStudent(null);
                                    setWalletStudent(opening ? s.id : null);
                                    if (opening) void loadStudentWallet(s.id);
                                  }}
                                >
                                  <span>{ar ? 'المحفظة والمشتريات' : 'Wallet (read-only)'}</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  data-testid={`student-parent-wa-${s.id}`}
                                  disabled={parentBusy === s.id}
                                  onClick={() => void openParentWhatsApp(s)}
                                >
                                  <span>{ar ? 'واتساب ولي الأمر' : 'Parent WhatsApp'}</span>
                                  <IconExternalLink size={14} />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setParentLinksStudent({ id: s.id, displayName: s.displayName })}
                                >
                                  <span>{ar ? 'رابط متابعة ولي الأمر' : 'Parent report link'}</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setAdjustWalletStudent({ id: s.id, displayName: s.displayName })}
                                >
                                  <span>{ar ? 'تعديل الرصيد' : 'Adjust wallet'}</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="danger"
                                  data-testid={`student-reset-password-${s.id}`}
                                  onClick={() => setResetStudent(s)}
                                >
                                  <span>{ar ? 'إعادة تعيين كلمة المرور' : 'Reset password'}</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={isFrozen ? 'primary' : 'danger'}
                                  data-testid={`student-status-btn-${s.id}`}
                                  aria-expanded={statusOpen}
                                  onClick={() => {
                                    setStatusReason('');
                                    setProfileStudent(null);
                                    setSelected(null);
                                    setGrantStudent(null);
                                    setStatusStudent((v) => (v === s.id ? null : s.id));
                                  }}
                                >
                                  <IconLock size={14} />
                                  <span>
                                    {isFrozen
                                      ? ar
                                        ? 'إعادة تفعيل الحساب'
                                        : 'Re-enable account'
                                      : ar
                                        ? 'تجميد الحساب'
                                        : 'Freeze account'}
                                  </span>
                                </Button>
                                {codingEnabled ? (
                                  <a
                                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control border border-border bg-field px-3 text-xs font-bold text-ink no-underline transition-colors hover:border-admin-border hover:bg-admin-selected hover:text-admin"
                                    href="#/admin/practice"
                                  >
                                    <span>{ar ? 'إدارة حدود التدريب' : 'Manage practice limits'}</span>
                                    <IconExternalLink size={14} />
                                  </a>
                                ) : null}
                              </div>
                              {parentStatus[s.id] ? (
                                <p role="status" className="text-xs font-semibold text-pending-fg">
                                  {parentStatus[s.id]}
                                </p>
                              ) : null}

                              {statusNotice[s.id] ? (
                                <p role="status" className="text-xs font-semibold text-primary-strong">
                                  {statusNotice[s.id]}
                                </p>
                              ) : null}

                              {statusOpen ? (
                                <div className="mt-2 space-y-2.5 border-t border-border/70 pt-3 text-sm">
                                  <p className="font-bold text-ink">
                                    {isFrozen
                                      ? ar
                                        ? 'تأكيد إعادة تفعيل حساب الطالب'
                                        : 'Confirm re-enabling student account'
                                      : ar
                                        ? 'تجميد حساب الطالب مؤقتًا'
                                        : 'Freeze student account'}
                                  </p>
                                  <p className="text-xs leading-relaxed text-muted">
                                    {isFrozen
                                      ? ar
                                        ? 'سيتمكن الطالب من تسجيل الدخول والوصول إلى دوراته مرة أخرى فور إعادة التفعيل.'
                                        : 'The student will be able to sign in and access their courses again immediately.'
                                      : ar
                                        ? 'سيتم إنهاء جميع جلسات الطالب النشطة فورًا ومنعه من تسجيل الدخول حتى تعيد تفعيل الحساب.'
                                        : 'All active sessions will be revoked immediately and sign-in will be blocked until re-enabled.'}
                                  </p>
                                  {!isFrozen ? (
                                    <input
                                      type="text"
                                      maxLength={300}
                                      aria-label={ar ? 'سبب التجميد (اختياري)' : 'Freeze reason (optional)'}
                                      value={statusReason}
                                      onChange={(e) => setStatusReason(e.target.value)}
                                      placeholder={
                                        ar
                                          ? 'سبب التجميد (اختياري، مثال: مشاركة الحساب)…'
                                          : 'Reason (optional, e.g. account sharing)…'
                                      }
                                      className={textInputClassName(false)}
                                    />
                                  ) : null}
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={isFrozen ? 'primary' : 'danger'}
                                      disabled={statusBusy}
                                      data-testid={`student-status-confirm-${s.id}`}
                                      onClick={() => void submitAccountStatus(s.id, !isFrozen)}
                                    >
                                      {statusBusy
                                        ? ar
                                          ? 'جاري التنفيذ…'
                                          : 'Saving…'
                                        : isFrozen
                                          ? ar
                                            ? 'تأكيد إعادة التفعيل'
                                            : 'Confirm re-enable'
                                          : ar
                                            ? 'تأكيد التجميد'
                                            : 'Confirm freeze'}
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      disabled={statusBusy}
                                      onClick={() => {
                                        setStatusStudent(null);
                                        setStatusReason('');
                                      }}
                                    >
                                      {ar ? 'إلغاء' : 'Cancel'}
                                    </Button>
                                  </div>
                                </div>
                              ) : null}

                              {grantStudent === s.id ? (
                                <div className="mt-2 space-y-2.5 border-t border-border/70 pt-3 text-sm">
                                  <p className="font-bold text-ink">
                                    {ar ? 'منح أو تمديد اشتراك يدوي' : 'Manual grant or extension'}
                                  </p>
                                  <div className="grid gap-2 sm:grid-cols-2">
                                    <FayqSelect
                                      ariaLabel={ar ? 'اختار الكورس' : 'Select course'}
                                      value={grantCourseId}
                                      onChange={setGrantCourseId}
                                      options={[
                                        { value: '', label: ar ? 'اختار الكورس…' : 'Select course…' },
                                        ...grantCourses.map((c) => ({
                                          value: c.id,
                                          label: ar ? c.titleAr : c.titleEn,
                                        })),
                                      ]}
                                    />
                                    <input
                                      type="number"
                                      aria-label={ar ? 'عدد الأيام' : 'Days'}
                                      min={1}
                                      max={3650}
                                      value={grantDays}
                                      onChange={(e) => setGrantDays(e.target.value)}
                                      placeholder={ar ? 'عدد الأيام (مثال 30)' : 'Days (e.g. 30)'}
                                      className={textInputClassName(false, 'tabular-nums')}
                                    />
                                  </div>
                                  <input
                                    type="text"
                                    aria-label={ar ? 'سبب المنح' : 'Audit reason'}
                                    value={grantReason}
                                    onChange={(e) => setGrantReason(e.target.value)}
                                    placeholder={ar ? 'السبب (مثال: دفع نقدي / منحة)...' : 'Audit reason (e.g. cash / scholarship)…'}
                                    className={textInputClassName(false)}
                                  />
                                    <div className="flex flex-wrap items-center gap-2">
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="admin"
                                        disabled={grantBusy || !grantCourseId || !grantReason.trim()}
                                        onClick={() => void submitGrant(s.id)}
                                      >
                                        {grantBusy ? (ar ? 'جاري التنفيذ…' : 'Saving…') : ar ? 'تأكيد المنح / التمديد' : 'Confirm grant'}
                                      </Button>
                                      {grantNotice[s.id] ? (
                                        <span role="status" className="text-xs font-bold text-primary-strong">
                                          {grantNotice[s.id]}
                                        </span>
                                      ) : null}
                                    </div>
                                  <div className="border-t border-border/60 pt-3">
                                    <p className="mb-2 text-xs font-bold text-muted">
                                      {ar ? 'اشتراكات الطالب الحالية والسابقة' : 'Student subscriptions'}
                                    </p>
                                    {subsLoading ? (
                                      <p className="text-xs text-muted">{ar ? 'جاري التحميل…' : 'Loading…'}</p>
                                    ) : subsData.length === 0 ? (
                                      <p className="text-xs text-muted">
                                        {ar ? 'لا توجد اشتراكات مسجّلة لهذا الطالب.' : 'No subscriptions recorded for this student.'}
                                      </p>
                                    ) : (
                                      <ul className="space-y-2">
                                        {subsData.map((sub) => {
                                          const editing = subsActionId === sub.id;
                                          const stateLabel =
                                            sub.state === 'REVOKED'
                                              ? ar ? 'مزال' : 'Revoked'
                                              : sub.state === 'ACTIVE'
                                                ? ar ? 'نشط' : 'Active'
                                                : sub.state === 'EXPIRED'
                                                  ? ar ? 'منتهي' : 'Expired'
                                                  : ar ? 'مجدول' : 'Scheduled';
                                          const stateCls =
                                            sub.state === 'REVOKED'
                                              ? 'border-error-fg/40 bg-error-bg text-error-fg'
                                              : sub.state === 'ACTIVE'
                                                ? 'border-success-fg/40 bg-success-bg text-success-fg'
                                                : 'border-border bg-field text-muted';
                                          return (
                                            <li
                                              key={sub.id}
                                              className="space-y-2 rounded-xl border border-border bg-field/40 p-3 text-xs"
                                            >
                                              <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="space-y-0.5">
                                                  <p className="font-bold text-ink">
                                                    {(ar ? sub.courseTitleAr : sub.courseTitleEn) || sub.courseId}
                                                  </p>
                                                  <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${stateCls}`}>
                                                      {stateLabel}
                                                    </span>
                                                    {sub.packageDerived ? (
                                                      <span className="rounded-full border border-pending-fg/40 bg-pending-bg px-2 py-0.5 text-[11px] font-bold text-pending-fg">
                                                        {ar ? 'ضمن باقة' : 'Package-derived'}
                                                      </span>
                                                    ) : null}
                                                    <span className="tabular-nums text-muted">
                                                      {sub.expiresAt
                                                        ? `${ar ? 'ينتهي:' : 'Expires:'} ${new Date(sub.expiresAt).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-GB')}`
                                                        : ar ? 'حتى الإزالة اليدوية' : 'Until removed'}
                                                    </span>
                                                  </div>
                                                  {sub.revokedReason ? (
                                                    <p className="text-[11px] text-error-fg">
                                                      {ar ? `سبب الإزالة: ${sub.revokedReason}` : `Revoked reason: ${sub.revokedReason}`}
                                                    </p>
                                                  ) : null}
                                                </div>
                                                {sub.state !== 'REVOKED' ? (
                                                  <div className="flex flex-wrap gap-1.5">
                                                    <Button
                                                      type="button"
                                                      size="sm"
                                                      variant="secondary"
                                                      onClick={() => {
                                                        setSubsActionId(sub.id);
                                                        setSubsActionMode('shorten');
                                                        setSubsExpiryInput(sub.expiresAt ? sub.expiresAt.slice(0, 10) : '');
                                                        setSubsReasonInput('');
                                                      }}
                                                    >
                                                      {ar ? 'تعديل المدة' : 'Edit expiry'}
                                                    </Button>
                                                    <Button
                                                      type="button"
                                                      size="sm"
                                                      variant="danger"
                                                      onClick={() => {
                                                        setSubsActionId(sub.id);
                                                        setSubsActionMode('revoke');
                                                        setSubsReasonInput('');
                                                      }}
                                                    >
                                                      {ar ? 'إزالة الاشتراك' : 'Remove access'}
                                                    </Button>
                                                  </div>
                                                ) : null}
                                              </div>
                                              {editing ? (
                                                <div className="space-y-2 border-t border-border/60 pt-2">
                                                  {sub.packageDerived ? (
                                                    <Notice kind="info" inline>
                                                      {ar
                                                        ? 'تنبيه: هذا الاشتراك ناتج عن شراء باقة. تعديله أو إزالته يؤثر على هذا الكورس فقط ولا يلغي السجل المالي.'
                                                        : 'Warning: This subscription came from a package purchase. Changing or removing it affects only this course and preserves financial history.'}
                                                    </Notice>
                                                  ) : null}
                                                  {subsActionMode === 'revoke' ? (
                                                    <p className="text-[11px] font-semibold text-error-fg">
                                                      {ar
                                                        ? 'سيُخفى هذا الكورس تمامًا من لوحة الطالب (ولن يظهر حتى كمنتهي).'
                                                        : 'The student will no longer see this course on their dashboard at all (not even as expired).'}
                                                    </p>
                                                  ) : (
                                                    <input
                                                      type="date"
                                                      aria-label={ar ? 'تاريخ الانتهاء الجديد (فارغ = حتى الإزالة)' : 'New expiry date (blank = until removed)'}
                                                      value={subsExpiryInput}
                                                      onChange={(e) => setSubsExpiryInput(e.target.value)}
                                                      className={textInputClassName(false, 'tabular-nums')}
                                                    />
                                                  )}
                                                  <input
                                                    type="text"
                                                    maxLength={240}
                                                    value={subsReasonInput}
                                                    onChange={(e) => setSubsReasonInput(e.target.value)}
                                                    placeholder={ar ? 'السبب (مطلوب للتدقيق)…' : 'Audit reason (required)…'}
                                                    className={textInputClassName(false)}
                                                  />
                                                  <div className="flex flex-wrap gap-2">
                                                    <Button
                                                      type="button"
                                                      size="sm"
                                                      variant={subsActionMode === 'revoke' ? 'danger' : 'admin'}
                                                      disabled={subsBusy || !subsReasonInput.trim()}
                                                      onClick={() => void submitSubscriptionUpdate(s.id, sub)}
                                                    >
                                                      {subsBusy
                                                        ? ar ? 'جاري التنفيذ…' : 'Saving…'
                                                        : subsActionMode === 'revoke'
                                                          ? ar ? 'تأكيد الإزالة' : 'Confirm remove'
                                                          : ar ? 'حفظ المدة' : 'Save expiry'}
                                                    </Button>
                                                    <Button
                                                      type="button"
                                                      size="sm"
                                                      variant="secondary"
                                                      disabled={subsBusy}
                                                      onClick={() => {
                                                        setSubsActionId(null);
                                                        setSubsActionMode(null);
                                                      }}
                                                    >
                                                      {ar ? 'إلغاء' : 'Cancel'}
                                                    </Button>
                                                  </div>
                                                </div>
                                              ) : null}
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    )}
                                  </div>
                                </div>
                              ) : null}
                              {walletStudent === s.id ? (
                                <div className="mt-2 space-y-3 border-t border-border/70 pt-3 text-xs">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-sm font-bold text-ink">
                                      {ar ? 'المحفظة وسجل المشتريات (للقراءة فقط)' : 'Wallet & purchase history (read-only)'}
                                    </p>
                                    <span className="rounded-full border border-border bg-field px-2 py-0.5 text-[11px] font-semibold text-muted">
                                      {ar ? 'عرض فقط' : 'Read-only'}
                                    </span>
                                  </div>
                                  {walletLoading ? (
                                    <p className="text-muted">{ar ? 'جاري التحميل…' : 'Loading…'}</p>
                                  ) : walletError ? (
                                    <Notice kind="error" inline>{walletError}</Notice>
                                  ) : walletData ? (
                                    <div className="space-y-3">
                                      <div className="grid gap-2 sm:grid-cols-2">
                                        <div className="rounded-xl border border-border bg-field/40 p-3">
                                          <p className="text-muted">{ar ? 'الرصيد الحالي' : 'Current balance'}</p>
                                          <p className="mt-0.5 text-base font-extrabold tabular-nums text-primary-strong">
                                            {formatMoney(walletData.balancePiastres, ar)}
                                          </p>
                                        </div>
                                        <div className="rounded-xl border border-border bg-field/40 p-3">
                                          <p className="text-muted">{ar ? 'مطابقة دفتر القيود' : 'Ledger reconciliation'}</p>
                                          <p className={`mt-0.5 font-bold ${walletData.matches ? 'text-success-fg' : 'text-error-fg'}`}>
                                            {formatMoney(walletData.ledgerBalancePiastres, ar)}{' '}
                                            {walletData.matches ? (ar ? '(متطابق)' : '(Matched)') : ar ? '(غير متطابق)' : '(Mismatch)'}
                                          </p>
                                        </div>
                                      </div>
                                      <div>
                                        <p className="mb-1.5 font-bold text-ink">{ar ? 'آخر قيود المحفظة' : 'Recent ledger entries'}</p>
                                        {walletData.entries.length === 0 ? (
                                          <p className="text-muted">{ar ? 'لا توجد حركات مسجّلة.' : 'No ledger entries.'}</p>
                                        ) : (
                                          <ul className="max-h-40 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border bg-field/30 px-3">
                                            {walletData.entries.map((e) => (
                                              <li key={e.id} className="flex items-center justify-between gap-2 py-2 tabular-nums">
                                                <span className="truncate text-muted">{e.entryType} · {e.refType}</span>
                                                <span className={`font-bold ${e.amountPiastres >= 0 ? 'text-success-fg' : 'text-ink'}`}>
                                                  {e.amountPiastres >= 0 ? '+' : ''}{formatMoney(e.amountPiastres, ar)}
                                                </span>
                                              </li>
                                            ))}
                                          </ul>
                                        )}
                                      </div>
                                      <div>
                                        <p className="mb-1.5 font-bold text-ink">
                                          {ar ? `مشتريات الكورسات (${walletData.purchases.length})` : `Course purchases (${walletData.purchases.length})`}
                                        </p>
                                        {walletData.purchases.length === 0 ? (
                                          <p className="text-muted">{ar ? 'لا توجد مشتريات كورسات.' : 'No course purchases.'}</p>
                                        ) : (
                                          <ul className="max-h-36 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border bg-field/30 px-3">
                                            {walletData.purchases.map((p) => (
                                              <li key={p.id} className="flex items-center justify-between gap-2 py-2 tabular-nums">
                                                <span className="truncate font-mono text-muted">{p.courseId.slice(0, 8)} · {new Date(p.createdAt).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-GB')}</span>
                                                <span className="font-bold text-ink">{formatMoney(p.pricePiastres, ar)}</span>
                                              </li>
                                            ))}
                                          </ul>
                                        )}
                                      </div>
                                    </div>
                                  ) : null}
                                </div>
                              ) : null}
                              {profileOpen ? <StudentProfileForm key={s.id} studentId={s.id} /> : null}
                              {devicesOpen ? <AdminStudentDevices studentId={s.id} /> : null}
                            </Card>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {data.students.length && (cursors.length > 1 || data.nextCursor) ? (
                  <nav
                    aria-label={ar ? 'صفحات دليل الطلاب' : 'Student directory pages'}
                    className="mt-4 flex flex-wrap items-center gap-3 tabular-nums"
                  >
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={cursors.length === 1}
                      disabledReason={{
                        ar: 'دي أول صفحة في قائمة الطلاب.',
                        en: 'You are on the first page of students.',
                      }}
                      onClick={() => setCursors((c) => c.slice(0, -1))}
                    >
                      <IconArrowStart size={16} />
                      <span>{ar ? 'السابق' : 'Previous'}</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!data.nextCursor}
                      disabledReason={{
                        ar: 'مفيش صفحات تانية من الطلاب.',
                        en: 'There are no more pages of students.',
                      }}
                      onClick={() => setCursors((c) => [...c, data.nextCursor])}
                    >
                      <span>{ar ? 'التالي' : 'Next'}</span>
                      <IconArrowEnd size={16} />
                    </Button>
                  </nav>
                  ) : null}
                </>
              )}
            </>
          )}
        </Container>
      </section>
      <AdminPasswordResetDialog student={resetStudent} onClose={() => setResetStudent(null)} />
      {parentLinksStudent ? (
        <AdminParentReportLinksDialog
          open
          studentId={parentLinksStudent.id}
          studentName={parentLinksStudent.displayName}
          onClose={() => setParentLinksStudent(null)}
        />
      ) : null}
      {adjustWalletStudent ? (
        <AdminWalletAdjustDialog
          open
          studentId={adjustWalletStudent.id}
          studentName={adjustWalletStudent.displayName}
          onClose={() => setAdjustWalletStudent(null)}
        />
      ) : null}
      <ConfirmDialog
        open={confirmSwitchStudentId !== null}
        title={ar ? 'تعديلات غير محفوظة' : 'Unsaved changes'}
        body={
          ar
            ? 'في تعديلات على بيانات الطالب لسه ما اتحفظتش وهتضيع لو كمّلت. متأكد؟'
            : 'Unsaved student details may be lost. Continue?'
        }
        confirmLabel={ar ? 'متابعة' : 'Continue'}
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onConfirm={() => {
          const targetId = confirmSwitchStudentId;
          setConfirmSwitchStudentId(null);
          if (targetId !== null) {
            setProfileStudent((v) => (v === targetId ? null : targetId));
          }
        }}
        onCancel={() => setConfirmSwitchStudentId(null)}
      />
    </main>
  );
}
