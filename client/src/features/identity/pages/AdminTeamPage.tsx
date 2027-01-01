import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiError, apiFetch, useAuth } from '../../../auth';
import { StatusBadge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { ConfirmDialog, Dialog } from '../../../components/ui/Dialog';
import { Drawer } from '../../../components/ui/Drawer';
import { useSuccessFeedback } from '../../../components/ui/ErrorFeedback';
import { Field, textInputClassName } from '../../../components/ui/Field';
import { FilterPills } from '../../../components/ui/FilterPills';
import { IconPlus, IconShield, IconUsers } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { PageHeader } from '../../../components/ui/PageHeader';
import { SectionPanel, SectionTabs, type SectionTab } from '../../../components/ui/SectionTabs';
import { localizeCode, useLang } from '../../../i18n';
import {
  ADMIN_PERMISSION_GROUPS,
  ADMIN_PRESETS,
  presetLabel,
  type AdminPermission,
  type AdminPresetKey,
} from '../permissions';

interface AdminSessionSummary {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  absoluteExpiresAt: string;
}

interface AdminMember {
  id: string;
  displayName: string;
  email: string;
  phone: string;
  role: 'ADMIN';
  isSuperAdmin: boolean;
  adminPreset: string | null;
  adminTitle: string | null;
  createdByUserId: string | null;
  permissions: AdminPermission[];
  createdAt: string;
  disabledAt: string | null;
  disabledReason: string | null;
  activeSessions: AdminSessionSummary[];
}

function PermissionMatrix({
  preset,
  selected,
  onPresetChange,
  onToggle,
  ar,
  disabled = false,
}: {
  preset: AdminPresetKey;
  selected: AdminPermission[];
  onPresetChange: (key: AdminPresetKey) => void;
  onToggle: (perm: AdminPermission) => void;
  ar: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-xs font-bold text-ink">
          {ar ? 'قالب سريع للصلاحيات' : 'Quick permission preset'}
        </p>
        <div className="flex flex-wrap gap-2">
          {ADMIN_PRESETS.map((p) => {
            const active = preset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                disabled={disabled}
                onClick={() => onPresetChange(p.key)}
                className={`min-h-[38px] cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  active
                    ? 'border-admin bg-admin text-admin-ink'
                    : 'border-border bg-field text-muted hover:border-border-strong hover:text-ink'
                }`}
              >
                {ar ? p.labelAr : p.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3">
        {ADMIN_PERMISSION_GROUPS.map((group) => (
          <div key={group.id} className="rounded-xl border border-border bg-field/40 p-3">
            <p className="mb-2.5 text-xs font-extrabold text-ink">
              {ar ? group.labelAr : group.labelEn}
            </p>
            <div className="space-y-2">
              {group.permissions.map((perm) => {
                const checked = selected.includes(perm.key);
                return (
                  <label
                    key={perm.key}
                    className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-start transition-colors ${
                      checked
                        ? 'border-admin/50 bg-admin-selected/50'
                        : 'border-border/70 bg-surface hover:border-border-strong'
                    } ${disabled ? 'opacity-60' : 'cursor-pointer'}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => onToggle(perm.key)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-admin-accent)]"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-ink">
                        {ar ? perm.labelAr : perm.labelEn}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">
                        {ar ? perm.descriptionAr : perm.descriptionEn}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const DRAWER_TABS: readonly SectionTab[] = [
  {
    id: 'permissions',
    ar: 'الصلاحيات',
    en: 'Permissions',
    descriptionAr: 'حدّد صلاحيات الوصول لهذا الحساب أو رقّيه إلى مسؤول رئيسي.',
    descriptionEn: 'Configure granular access or promote this account to Super Admin.',
  },
  {
    id: 'security',
    ar: 'الجلسات والأمان',
    en: 'Sessions & security',
    descriptionAr: 'تابع الجلسات النشطة وانهِ أي جلسة أو أعد تعيين كلمة المرور.',
    descriptionEn: 'Inspect and revoke active sessions or reset a sub-admin password.',
  },
];

export function AdminTeamPage(): JSX.Element {
  const { user: currentUser } = useAuth();
  const { lang, t } = useLang();
  const ar = lang === 'ar';
  const showSuccess = useSuccessFeedback();

  const [members, setMembers] = useState<AdminMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [search, setSearch] = useState('');
  const [cfReminderEmail, setCfReminderEmail] = useState<string | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [cName, setCName] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cTitle, setCTitle] = useState('');
  const [cPassword, setCPassword] = useState('');
  const [cCurrentPassword, setCCurrentPassword] = useState('');
  const [cIsSuperAdmin, setCIsSuperAdmin] = useState(false);
  const [cMustChange, setCMustChange] = useState(true);
  const [cPreset, setCPreset] = useState<AdminPresetKey>('GRADER');
  const [cPerms, setCPerms] = useState<AdminPermission[]>([
    'dashboard.view',
    'grading.review',
    'students.view',
    'parent_reports.manage',
  ]);

  // Edit drawer state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'permissions' | 'security'>('permissions');
  const [eTitle, setETitle] = useState('');
  const [eIsSuperAdmin, setEIsSuperAdmin] = useState(false);
  const [ePreset, setEPreset] = useState<AdminPresetKey>('CUSTOM');
  const [ePerms, setEPerms] = useState<AdminPermission[]>([]);
  const [eCurrentPassword, setECurrentPassword] = useState('');
  const [eBusy, setEBusy] = useState(false);
  const [eError, setEError] = useState<string | null>(null);

  // Reset sub-admin password
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetActorPass, setResetActorPass] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  // Freeze confirm
  const [freezeTarget, setFreezeTarget] = useState<AdminMember | null>(null);
  const [freezeBusy, setFreezeBusy] = useState(false);

  const selected = useMemo(
    () => members.find((m) => m.id === selectedId) ?? null,
    [members, selectedId],
  );

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiFetch<{ data?: { users?: AdminMember[] } }>(
        `/admin/users${qs.toString() ? `?${qs.toString()}` : ''}`,
        { retryOnAuth: true },
      );
      setMembers(res.data?.users ?? []);
    } catch (err) {
      setLoadError(err instanceof ApiError ? localizeCode(t, err.code) : t.err_SERVICE_ERROR);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, t]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  function openEdit(member: AdminMember) {
    setSelectedId(member.id);
    setDrawerTab('permissions');
    setETitle(member.adminTitle ?? '');
    setEIsSuperAdmin(member.isSuperAdmin);
    setEPreset(
      member.adminPreset && ['CONTENT', 'GRADER', 'FINANCE', 'SUPPORT', 'CUSTOM'].includes(member.adminPreset)
        ? (member.adminPreset as AdminPresetKey)
        : 'CUSTOM',
    );
    setEPerms(member.permissions);
    setECurrentPassword('');
    setResetNewPass('');
    setResetActorPass('');
    setEError(null);
  }

  function applyPreset(
    key: AdminPresetKey,
    setPreset: (k: AdminPresetKey) => void,
    setPerms: (p: AdminPermission[]) => void,
  ) {
    setPreset(key);
    const found = ADMIN_PRESETS.find((p) => p.key === key);
    if (found && key !== 'CUSTOM') setPerms([...found.permissions]);
  }

  function togglePerm(
    perm: AdminPermission,
    list: AdminPermission[],
    setPerms: (p: AdminPermission[]) => void,
    setPreset: (k: AdminPresetKey) => void,
  ) {
    const next = list.includes(perm) ? list.filter((x) => x !== perm) : [...list, perm];
    setPerms(next);
    setPreset('CUSTOM');
  }

  function resetCreateForm() {
    setCName('');
    setCEmail('');
    setCPhone('');
    setCTitle('');
    setCPassword('');
    setCCurrentPassword('');
    setCIsSuperAdmin(false);
    setCMustChange(true);
    setCPreset('GRADER');
    setCPerms(['dashboard.view', 'grading.review', 'students.view', 'parent_reports.manage']);
    setCreateError(null);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);
    if (!cIsSuperAdmin && cPerms.length === 0) {
      setCreateError(
        ar ? 'اختر صلاحية واحدة على الأقل للمسؤول الفرعي.' : 'Select at least one permission for the sub-admin.',
      );
      return;
    }
    setCreateBusy(true);
    try {
      const res = await apiFetch<{ data?: { user?: { email?: string } } }>('/admin/users', {
        method: 'POST',
        retryOnAuth: false,
        body: {
          displayName: cName.trim(),
          email: cEmail.trim(),
          phone: cPhone.trim(),
          password: cPassword,
          isSuperAdmin: cIsSuperAdmin,
          adminTitle: cTitle.trim() || null,
          mustChangePassword: cMustChange,
          ...(cIsSuperAdmin
            ? { currentPassword: cCurrentPassword }
            : { adminPreset: cPreset, permissions: cPerms }),
        },
      });
      const createdEmail = res.data?.user?.email ?? cEmail.trim();
      setCfReminderEmail(createdEmail);
      setCreateOpen(false);
      resetCreateForm();
      showSuccess(ar ? 'تم إنشاء حساب الإدارة بنجاح.' : 'Admin account created.');
      await loadMembers();
    } catch (err) {
      setCreateError(err instanceof ApiError ? localizeCode(t, err.code) : t.err_SERVICE_ERROR);
    } finally {
      setCreateBusy(false);
    }
  }

  async function handleSavePermissions(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setEError(null);
    if (!eIsSuperAdmin && ePerms.length === 0) {
      setEError(
        ar ? 'اختر صلاحية واحدة على الأقل للمسؤول الفرعي.' : 'Select at least one permission for the sub-admin.',
      );
      return;
    }
    setEBusy(true);
    try {
      const promotingToSuper = !selected.isSuperAdmin && eIsSuperAdmin;
      await apiFetch(`/admin/users/${encodeURIComponent(selected.id)}/permissions`, {
        method: 'PATCH',
        retryOnAuth: false,
        body: {
          isSuperAdmin: eIsSuperAdmin,
          adminTitle: eTitle.trim() || null,
          ...(eIsSuperAdmin
            ? promotingToSuper
              ? { currentPassword: eCurrentPassword }
              : {}
            : { adminPreset: ePreset, permissions: ePerms }),
        },
      });
      setECurrentPassword('');
      showSuccess(ar ? 'تم تحديث الصلاحيات فورًا.' : 'Permissions updated immediately.');
      await loadMembers();
    } catch (err) {
      setEError(err instanceof ApiError ? localizeCode(t, err.code) : t.err_SERVICE_ERROR);
    } finally {
      setEBusy(false);
    }
  }

  async function handleToggleFreeze() {
    if (!freezeTarget) return;
    const disable = !freezeTarget.disabledAt;
    setFreezeBusy(true);
    try {
      await apiFetch(`/admin/users/${encodeURIComponent(freezeTarget.id)}/status`, {
        method: 'PATCH',
        retryOnAuth: false,
        body: { disabled: disable, reason: disable ? 'Disabled by Super Admin' : null },
      });
      showSuccess(
        disable
          ? ar
            ? 'تم تجميد الحساب وإلغاء جلساته.'
            : 'Account frozen and sessions revoked.'
          : ar
            ? 'تم إعادة تفعيل الحساب.'
            : 'Account re-enabled.',
      );
      setFreezeTarget(null);
      await loadMembers();
    } catch (err) {
      setLoadError(err instanceof ApiError ? localizeCode(t, err.code) : t.err_SERVICE_ERROR);
    } finally {
      setFreezeBusy(false);
    }
  }

  async function handleRevokeSession(userId: string, sessionId: string) {
    try {
      await apiFetch(`/admin/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        retryOnAuth: false,
      });
      showSuccess(ar ? 'تم إنهاء الجلسة.' : 'Session revoked.');
      await loadMembers();
    } catch (err) {
      setEError(err instanceof ApiError ? localizeCode(t, err.code) : t.err_SERVICE_ERROR);
    }
  }

  async function handleResetSubAdminPassword(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setResetBusy(true);
    setEError(null);
    try {
      await apiFetch(`/admin/users/${encodeURIComponent(selected.id)}/password-reset`, {
        method: 'POST',
        retryOnAuth: false,
        body: { newPassword: resetNewPass, currentPassword: resetActorPass },
      });
      setResetNewPass('');
      setResetActorPass('');
      showSuccess(
        ar
          ? 'تم تغيير كلمة المرور المؤقتة وإنهاء جلسات الحساب.'
          : 'Temporary password updated and sessions revoked.',
      );
      await loadMembers();
    } catch (err) {
      setEError(err instanceof ApiError ? localizeCode(t, err.code) : t.err_SERVICE_ERROR);
    } finally {
      setResetBusy(false);
    }
  }

  const isEditingSelf = Boolean(selected && currentUser && selected.id === currentUser.id);

  return (
    <div className="space-y-5">
      <PageHeader
        tone="admin"
        icon={<IconUsers size={22} />}
        title={ar ? 'فريق الإدارة والصلاحيات' : 'Admin team & permissions'}
        description={
          ar
            ? 'أنشئ حسابات مسؤولين رئيسيين أو مسؤولين فرعيين بصلاحيات محددة، وتابع الجلسات النشطة.'
            : 'Create Super Admins or scoped Sub-Admins with granular permissions and manage active sessions.'
        }
        actions={
          <Button
            variant="admin"
            onClick={() => {
              resetCreateForm();
              setCreateOpen(true);
            }}
          >
            <IconPlus size={16} />
            <span>{ar ? 'إضافة مسؤول / مساعد' : 'Add admin / sub-admin'}</span>
          </Button>
        }
      />

      {cfReminderEmail ? (
        <Notice kind="info">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {ar
                ? `تذكير Cloudflare Access: أضف البريد الإلكتروني (${cfReminderEmail}) إلى سياسة Cloudflare Access إذا كان الوصول إلى /api/admin مقيدًا بالبريد.`
                : `Cloudflare Access reminder: add (${cfReminderEmail}) to your Cloudflare Access policy if /api/admin is restricted by email.`}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setCfReminderEmail(null)}>
              {ar ? 'إخفاء' : 'Dismiss'}
            </Button>
          </div>
        </Notice>
      ) : null}

      <Card tone="admin">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <FilterPills
            ariaLabel={ar ? 'تصفية حسب حالة الحساب' : 'Filter by account status'}
            value={statusFilter}
            onChange={(v) => setStatusFilter(v)}
            options={[
              { value: 'all', label: ar ? 'الكل' : 'All' },
              { value: 'active', label: ar ? 'نشط' : 'Active' },
              { value: 'disabled', label: ar ? 'مجمّد' : 'Frozen' },
            ]}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={ar ? 'بحث بالاسم أو البريد أو الهاتف...' : 'Search name, email, or phone...'}
            className={`${textInputClassName(false)} sm:max-w-[280px]`}
          />
        </div>

        {loadError ? <Notice kind="error">{loadError}</Notice> : null}

        {loading ? (
          <Loading text={t.loading} />
        ) : members.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border-strong bg-field/40 px-4 py-8 text-center">
            <p className="text-sm font-bold text-ink">
              {ar ? 'لا يوجد حسابات مطابقة' : 'No matching admin accounts'}
            </p>
            <p className="mt-1 text-xs text-muted">
              {ar ? 'جرّب تغيير البحث أو إضافة حساب جديد.' : 'Try changing filters or adding a new member.'}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {members.map((member) => {
              const isSelf = currentUser?.id === member.id;
              return (
                <div
                  key={member.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface p-4 text-start transition-colors hover:border-border-strong"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-ink">
                          {member.displayName}
                          {isSelf ? (
                            <span className="ms-2 text-xs font-semibold text-muted">
                              ({ar ? 'أنت' : 'You'})
                            </span>
                          ) : null}
                        </p>
                        <p dir="ltr" className="truncate text-xs text-muted">
                          {member.email}
                        </p>
                      </div>
                      <StatusBadge tone={member.disabledAt ? 'error' : 'success'} dot>
                        {member.disabledAt ? (ar ? 'مجمّد' : 'Frozen') : ar ? 'نشط' : 'Active'}
                      </StatusBadge>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone={member.isSuperAdmin ? 'admin' : 'info'}>
                        <span className="inline-flex items-center gap-1">
                          <IconShield size={12} />
                          <span>
                            {member.isSuperAdmin
                              ? ar
                                ? 'مسؤول رئيسي'
                                : 'Super Admin'
                              : ar
                                ? 'مسؤول فرعي'
                                : 'Sub-Admin'}
                          </span>
                        </span>
                      </StatusBadge>
                      {!member.isSuperAdmin ? (
                        <StatusBadge tone="neutral">
                          {presetLabel(member.adminPreset, ar)}
                        </StatusBadge>
                      ) : null}
                      {member.adminTitle ? (
                        <StatusBadge tone="neutral">{member.adminTitle}</StatusBadge>
                      ) : null}
                    </div>

                    <p className="text-xs text-muted">
                      {member.isSuperAdmin
                        ? ar
                          ? 'صلاحيات كاملة على المنصة والفريق والإعدادات'
                          : 'Full access to platform, team, and settings'
                        : ar
                          ? `${member.permissions.length} صلاحيات مفعّلة`
                          : `${member.permissions.length} enabled permissions`}{' '}
                      ·{' '}
                      {ar
                        ? `${member.activeSessions.length} جلسة نشطة`
                        : `${member.activeSessions.length} active session(s)`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                    <Button variant="secondary" size="sm" onClick={() => openEdit(member)}>
                      {ar ? 'إدارة الصلاحيات والجلسات' : 'Manage permissions & sessions'}
                    </Button>
                    {!isSelf ? (
                      <Button
                        variant={member.disabledAt ? 'primary' : 'danger'}
                        size="sm"
                        onClick={() => setFreezeTarget(member)}
                      >
                        {member.disabledAt
                          ? ar
                            ? 'إعادة تفعيل'
                            : 'Re-enable'
                          : ar
                            ? 'تجميد الحساب'
                            : 'Freeze'}
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Create Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => !createBusy && setCreateOpen(false)}
        title={ar ? 'إضافة مسؤول أو مساعد جديد' : 'Add admin or sub-admin'}
        size="lg"
      >
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4 text-start">
          {createError ? <Notice kind="error">{createError}</Notice> : null}

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setCIsSuperAdmin(false)}
              className={`min-h-[48px] cursor-pointer rounded-xl border p-3 text-start transition-colors ${
                !cIsSuperAdmin
                  ? 'border-admin bg-admin-selected/70 text-ink'
                  : 'border-border bg-field text-muted hover:border-border-strong'
              }`}
            >
              <span className="block text-sm font-extrabold">
                {ar ? 'مسؤول فرعي (صلاحيات محددة)' : 'Sub-Admin (scoped)'}
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {ar ? 'اختر بالضبط الصفحات والأوامر المسموحة.' : 'Pick exact permitted sections and actions.'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setCIsSuperAdmin(true)}
              className={`min-h-[48px] cursor-pointer rounded-xl border p-3 text-start transition-colors ${
                cIsSuperAdmin
                  ? 'border-admin bg-admin-selected/70 text-ink'
                  : 'border-border bg-field text-muted hover:border-border-strong'
              }`}
            >
              <span className="block text-sm font-extrabold">
                {ar ? 'مسؤول رئيسي (صلاحيات كاملة)' : 'Super Admin (full access)'}
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {ar ? 'تحكم كامل بما في ذلك الفريق وإعدادات الدفع.' : 'Full control including team and payment settings.'}
              </span>
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="team-create-name" label={ar ? 'الاسم المعروض' : 'Display name'}>
              <input
                id="team-create-name"
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                className={textInputClassName(false)}
              />
            </Field>
            <Field id="team-create-title" label={ar ? 'المسمى الوظيفي (اختياري)' : 'Role title (optional)'}>
              <input
                id="team-create-title"
                value={cTitle}
                onChange={(e) => setCTitle(e.target.value)}
                placeholder={ar ? 'مثال: مصحح رياضيات' : 'e.g. Math Grader'}
                className={textInputClassName(false)}
              />
            </Field>
            <Field id="team-create-email" label={ar ? 'البريد الإلكتروني' : 'Email'}>
              <input
                id="team-create-email"
                required
                type="email"
                dir="ltr"
                value={cEmail}
                onChange={(e) => setCEmail(e.target.value)}
                className={textInputClassName(false)}
              />
            </Field>
            <Field id="team-create-phone" label={ar ? 'رقم الهاتف' : 'Phone number'}>
              <input
                id="team-create-phone"
                required
                type="tel"
                dir="ltr"
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                className={textInputClassName(false)}
              />
            </Field>
          </div>

          <Field id="team-create-password" label={ar ? 'كلمة المرور المؤقتة (8 أحرف على الأقل)' : 'Temporary password (min 8 chars)'}>
            <input
              id="team-create-password"
              required
              minLength={8}
              type="password"
              value={cPassword}
              onChange={(e) => setCPassword(e.target.value)}
              className={textInputClassName(false)}
            />
          </Field>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
            <input
              type="checkbox"
              checked={cMustChange}
              onChange={(e) => setCMustChange(e.target.checked)}
              className="h-4 w-4 accent-[var(--color-admin-accent)]"
            />
            <span>
              {ar
                ? 'إجبار المستخدم على تغيير كلمة المرور عند أول تسجيل دخول'
                : 'Require password change on first sign-in'}
            </span>
          </label>

          {cIsSuperAdmin ? (
            <div className="space-y-3 rounded-xl border border-pending-fg/50 bg-pending-bg p-3">
              <p className="text-xs font-semibold text-pending-fg">
                {ar
                  ? 'تنبيه أمني: المسؤول الرئيسي يمكنه إدارة الفريق وإعدادات الدفع وسجل التدقيق. أدخل كلمة مرورك الحالية للتأكيد.'
                  : 'Security notice: Super Admins control team accounts, payment settings, and audit logs. Enter your current password to confirm.'}
              </p>
              <Field id="team-create-confirm-pw" label={ar ? 'كلمة مرورك الحالية للتأكيد' : 'Your current password to confirm'}>
                <input
                  id="team-create-confirm-pw"
                  required
                  type="password"
                  value={cCurrentPassword}
                  onChange={(e) => setCCurrentPassword(e.target.value)}
                  className={textInputClassName(false)}
                />
              </Field>
            </div>
          ) : (
            <PermissionMatrix
              preset={cPreset}
              selected={cPerms}
              onPresetChange={(k) => applyPreset(k, setCPreset, setCPerms)}
              onToggle={(p) => togglePerm(p, cPerms, setCPerms, setCPreset)}
              ar={ar}
            />
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setCreateOpen(false)} disabled={createBusy}>
              {t.cancel}
            </Button>
            <Button variant="admin" type="submit" disabled={createBusy}>
              {createBusy ? t.loading : ar ? 'إنشاء الحساب' : 'Create account'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Member Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        titleId="admin-team-drawer-title"
        closeLabel={ar ? 'إغلاق' : 'Close'}
        header={
          <div className="min-w-0">
            <h2 id="admin-team-drawer-title" className="truncate text-base font-extrabold text-ink">
              {selected?.displayName ?? ''}
            </h2>
            {selected?.email ? (
              <p dir="ltr" className="mt-0.5 truncate text-xs text-muted">
                {selected.email}
              </p>
            ) : null}
          </div>
        }
        maxWidthClass="sm:max-w-xl"
        subHeader={
          <SectionTabs
            value={drawerTab}
            prefix="admin-team-drawer"
            label={ar ? 'إدارة عضو فريق الإدارة' : 'Manage admin team member'}
            onChange={(id) => setDrawerTab(id as 'permissions' | 'security')}
            tabs={[...DRAWER_TABS]}
          />
        }
      >
        {selected ? (
          <div className="space-y-4 text-start">
            {eError ? <Notice kind="error">{eError}</Notice> : null}
            <SectionPanel tab={DRAWER_TABS[0]} prefix="admin-team-drawer" active={drawerTab === 'permissions'}>
              {isEditingSelf ? (
                <Notice kind="info">
                  {ar
                    ? 'لا يمكنك تعديل صلاحيات حسابك الحالي لحماية الوصول إلى المنصة.'
                    : 'You cannot modify your own permissions to prevent lockouts.'}
                </Notice>
              ) : (
                <form onSubmit={(e) => void handleSavePermissions(e)} className="space-y-4">
                  <Field id="team-edit-title" label={ar ? 'المسمى الوظيفي (اختياري)' : 'Role title (optional)'}>
                    <input
                      id="team-edit-title"
                      value={eTitle}
                      onChange={(e) => setETitle(e.target.value)}
                      className={textInputClassName(false)}
                    />
                  </Field>

                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-field/60 p-3 text-xs font-bold text-ink">
                    <input
                      type="checkbox"
                      checked={eIsSuperAdmin}
                      onChange={(e) => setEIsSuperAdmin(e.target.checked)}
                      className="h-4 w-4 accent-[var(--color-admin-accent)]"
                    />
                    <span>{ar ? 'مسؤول رئيسي (صلاحيات كاملة)' : 'Super Admin (full access)'}</span>
                  </label>

                  {!selected.isSuperAdmin && eIsSuperAdmin ? (
                    <Field id="team-edit-confirm-pw" label={ar ? 'أدخل كلمة مرورك الحالية لتأكيد الترقية' : 'Confirm your current password to promote'}>
                      <input
                        id="team-edit-confirm-pw"
                        required
                        type="password"
                        value={eCurrentPassword}
                        onChange={(e) => setECurrentPassword(e.target.value)}
                        className={textInputClassName(false)}
                      />
                    </Field>
                  ) : null}

                  {!eIsSuperAdmin ? (
                    <PermissionMatrix
                      preset={ePreset}
                      selected={ePerms}
                      onPresetChange={(k) => applyPreset(k, setEPreset, setEPerms)}
                      onToggle={(p) => togglePerm(p, ePerms, setEPerms, setEPreset)}
                      ar={ar}
                    />
                  ) : null}

                  <div className="flex justify-end pt-2">
                    <Button variant="admin" type="submit" disabled={eBusy}>
                      {eBusy ? t.loading : ar ? 'حفظ الصلاحيات' : 'Save permissions'}
                    </Button>
                  </div>
                </form>
              )}
            </SectionPanel>

            <SectionPanel tab={DRAWER_TABS[1]} prefix="admin-team-drawer" active={drawerTab === 'security'}>
              <div className="space-y-4">
                <div>
                  <h3 className="mb-2 text-sm font-bold text-ink">
                    {ar ? 'الجلسات النشطة' : 'Active sessions'}
                  </h3>
                  {selected.activeSessions.length === 0 ? (
                    <p className="text-xs text-muted">{ar ? 'لا توجد جلسات نشطة حاليًا.' : 'No active sessions.'}</p>
                  ) : (
                    <div className="space-y-2">
                      {selected.activeSessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-field/40 p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p dir="ltr" className="font-mono text-[11px] text-ink">
                              {s.id.slice(0, 8)}...
                            </p>
                            <p className="text-muted">
                              {ar ? 'آخر نشاط:' : 'Last used:'}{' '}
                              <span dir="ltr">{new Date(s.lastUsedAt).toLocaleString()}</span>
                            </p>
                          </div>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => void handleRevokeSession(selected.id, s.id)}
                          >
                            {ar ? 'إنهاء الجلسة' : 'Revoke'}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {!selected.isSuperAdmin && !isEditingSelf ? (
                  <form
                    onSubmit={(e) => void handleResetSubAdminPassword(e)}
                    className="space-y-3 rounded-xl border border-border bg-field/40 p-3"
                  >
                    <h3 className="text-sm font-bold text-ink">
                      {ar ? 'إعادة تعيين كلمة مرور المسؤول الفرعي' : 'Reset sub-admin password'}
                    </h3>
                    <Field id="team-reset-new-pw" label={ar ? 'كلمة المرور المؤقتة الجديدة' : 'New temporary password'}>
                      <input
                        id="team-reset-new-pw"
                        required
                        minLength={8}
                        type="password"
                        value={resetNewPass}
                        onChange={(e) => setResetNewPass(e.target.value)}
                        className={textInputClassName(false)}
                      />
                    </Field>
                    <Field id="team-reset-actor-pw" label={ar ? 'كلمة مرورك الحالية للتأكيد' : 'Your current password to confirm'}>
                      <input
                        id="team-reset-actor-pw"
                        required
                        type="password"
                        value={resetActorPass}
                        onChange={(e) => setResetActorPass(e.target.value)}
                        className={textInputClassName(false)}
                      />
                    </Field>
                    <Button variant="secondary" size="sm" type="submit" disabled={resetBusy}>
                      {resetBusy ? t.loading : ar ? 'تغيير كلمة المرور وإنهاء الجلسات' : 'Reset password & revoke sessions'}
                    </Button>
                  </form>
                ) : null}
              </div>
            </SectionPanel>
          </div>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={Boolean(freezeTarget)}
        title={
          freezeTarget?.disabledAt
            ? ar
              ? 'إعادة تفعيل الحساب؟'
              : 'Re-enable account?'
            : ar
              ? 'تجميد الحساب؟'
              : 'Freeze account?'
        }
        body={
          freezeTarget?.disabledAt
            ? ar
              ? `سيتمكن (${freezeTarget.displayName}) من تسجيل الدخول مجددًا.`
              : `${freezeTarget.displayName} will be able to sign in again.`
            : ar
              ? `سيتم منع (${freezeTarget?.displayName ?? ''}) من الدخول وإنهاء جميع جلساته فورًا.`
              : `${freezeTarget?.displayName ?? ''} will be blocked and all active sessions revoked immediately.`
        }
        confirmLabel={
          freezeBusy
            ? t.loading
            : freezeTarget?.disabledAt
              ? ar
                ? 'إعادة تفعيل'
                : 'Re-enable'
              : ar
                ? 'تجميد الحساب'
                : 'Freeze'
        }
        cancelLabel={t.cancel}
        onCancel={() => !freezeBusy && setFreezeTarget(null)}
        onConfirm={() => void handleToggleFreeze()}
      />
    </div>
  );
}
