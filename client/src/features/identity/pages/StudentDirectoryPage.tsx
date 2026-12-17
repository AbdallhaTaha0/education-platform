import { useEffect, useState } from 'react';
import { apiFetch, useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { Card, Container } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { FayqSelect } from '../../../components/ui/FayqSelect';
import { EmptyState, Loading, Notice } from '../../../components/ui/Notice';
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
import { StudentProfileForm } from '../components/StudentProfileForm';
import { useCodingIde } from '../../../features';

interface StudentRow {
  id: string;
  displayName: string;
  email: string;
  createdAt: string;
  disabledAt?: string | null;
  disabledReason?: string | null;
}

interface Page {
  students: StudentRow[];
  nextCursor: string | null;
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
  const [confirmSwitchStudentId, setConfirmSwitchStudentId] = useState<string | null>(null);
  const [statusStudent, setStatusStudent] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusNotice, setStatusNotice] = useState<Record<string, string>>({});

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
    if (!grantStudent || grantCourses.length > 0) return;
    void apiFetch<{ data: { courses: Array<{ id: string; titleAr: string; titleEn: string }> } }>(
      '/admin/catalog/courses?page=1&pageSize=100',
      { retryOnAuth: true },
    )
      .then((res) => setGrantCourses(res.data.courses ?? []))
      .catch(() => undefined);
  }, [grantStudent, grantCourses.length]);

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

  function exportCsv(): void {
    if (!data?.students.length) return;
    const escape = (value: string) => {
      const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = ar
      ? ['الاسم', 'البريد الإلكتروني', 'تاريخ التسجيل']
      : ['Name', 'Email', 'Joined'];
    const rows = data.students.map((s) => [
      escape(s.displayName),
      escape(s.email),
      escape(new Date(s.createdAt).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-GB')),
    ]);
    const csv = '\uFEFF' + [header.map(escape).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fayq-students-page-${cursors.length}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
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
                className={!data?.students.length ? 'opacity-50' : undefined}
                data-testid="students-export-csv"
                disabled={!data?.students.length}
                onClick={exportCsv}
              >
                <span>{ar ? 'تصدير CSV (إكسل)' : 'Export CSV (Excel)'}</span>
              </Button>
            ) : null}
          </div>

          {user?.role !== 'ADMIN' ? (
            <div className="mt-5">
              <Notice kind="error">{ar ? 'متاح لحسابات الإدارة فقط' : 'ADMIN only'}</Notice>
            </div>
          ) : (
            <>
              <div className="my-5 rounded-2xl border border-border bg-surface p-4">
                <Field
                  id="student-directory-search"
                  label={ar ? 'ابحث بالاسم أو البريد الإلكتروني' : 'Search by name or email'}
                  startAdornment={<IconSearch size={18} />}
                  className="!mb-0"
                >
                  <input
                    id="student-directory-search"
                    maxLength={100}
                    placeholder={ar ? 'مثال: أحمد…' : 'e.g. Ahmed…'}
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
                <Loading text={ar ? 'جاري التحميل…' : 'Loading…'} />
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
                                    setProfileStudent(null);
                                    setSelected(null);
                                    setGrantStudent((v) => (v === s.id ? null : s.id));
                                  }}
                                >
                                  <span>{ar ? 'منح / تمديد اشتراك' : 'Grant / extend access'}</span>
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
