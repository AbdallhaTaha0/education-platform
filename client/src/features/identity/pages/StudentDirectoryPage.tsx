import { useState } from 'react';
import { useAuth } from '../../../auth';
import { useLang } from '../../../i18n';
import { useCodingIde } from '../../../features';
import { Container } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { FilterPills } from '../../../components/ui/FilterPills';
import { EmptyState, Notice } from '../../../components/ui/Notice';
import { PageHeader } from '../../../components/ui/PageHeader';
import { StudentDirectorySkeleton } from '../../../components/ui/Skeletons';
import { Field, adornedInputClassName } from '../../../components/ui/Field';
import {
  IconArrowEnd,
  IconArrowStart,
  IconSearch,
  IconUsers,
} from '../../../components/ui/Icons';
import { formatNumber } from '../../../utils/format';
import { AdminPasswordResetDialog } from '../components/AdminPasswordResetDialog';
import {
  AdminParentReportLinksDialog,
  AdminWalletAdjustDialog,
} from '../components/AdminStudentExtras';
import { StudentActionMenu } from '../components/student-directory/StudentActionMenu';
import { StudentDetailDrawer } from '../components/student-directory/StudentDetailDrawer';
import { StudentDirectoryList } from '../components/student-directory/StudentDirectoryList';
import { useStudentDirectory } from '../components/student-directory/useStudentDirectory';
import type { StudentRow } from '../components/student-directory/types';

export function StudentDirectoryPage(): JSX.Element {
  const codingEnabled = useCodingIde();
  const { user } = useAuth();
  const { lang } = useLang();
  const ar = lang === 'ar';
  const dir = useStudentDirectory(ar, user?.role === 'ADMIN');

  const [walletRefreshKey, setWalletRefreshKey] = useState(0);
  const [resetStudent, setResetStudent] = useState<StudentRow | null>(null);
  const [parentLinksStudent, setParentLinksStudent] = useState<{ id: string; displayName: string } | null>(null);
  const [adjustWalletStudent, setAdjustWalletStudent] = useState<{ id: string; displayName: string } | null>(null);

  const activeStudent = dir.data?.students.find((s) => s.id === dir.activeStudentId) ?? null;
  const menuStudent = dir.data?.students.find((s) => s.id === dir.openMenuId) ?? null;
  const hasChildDialogOpen = Boolean(
    resetStudent || parentLinksStudent || adjustWalletStudent || dir.pendingSwitch,
  );

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <PageHeader
            icon={<IconUsers size={20} />}
            title={ar ? 'دليل الطلاب' : 'Student directory'}
            description={
              ar
                ? 'ابحث عن أي طالب وافتح لوحة الإدارة الجانبية لمراجعة بياناته واشتراكاته ومحفظته وأجهزته.'
                : 'Search students and open the slide-over panel to manage details, access, wallet, and devices.'
            }
            actions={
              user?.role === 'ADMIN' ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid="students-export-csv"
                  disabled={dir.exportBusy}
                  onClick={() => void dir.exportCsv()}
                >
                  <span>
                    {dir.exportBusy
                      ? ar ? 'جاري التصدير…' : 'Exporting…'
                      : ar ? 'تصدير CSV (السيرفر)' : 'Export CSV (Excel)'}
                  </span>
                </Button>
              ) : undefined
            }
          />

          {dir.exportError ? (
            <div className="mt-3">
              <Notice kind="error">{dir.exportError}</Notice>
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
                    value={dir.search}
                    onChange={(e) => {
                      dir.setSearch(e.target.value);
                      dir.setCursors([null]);
                    }}
                  />
                </Field>
                <FilterPills
                  className="mt-3 border-t border-border/70 pt-3"
                  ariaLabel={ar ? 'تصفية حسب حالة الحساب' : 'Filter by account status'}
                  value={dir.statusFilter}
                  options={[
                    { value: 'all', label: ar ? 'الكل' : 'All' },
                    { value: 'active', label: ar ? 'الحسابات النشطة' : 'Active' },
                    { value: 'disabled', label: ar ? 'الحسابات المجمّدة' : 'Frozen' },
                  ]}
                  onChange={(value) => {
                    dir.setStatusFilter(value);
                    dir.setCursors([null]);
                  }}
                />
              </div>

              {dir.error ? (
                <div className="mt-4 space-y-3">
                  <Notice kind="error">
                    {ar ? 'ما قدرناش نحمّل قائمة الطلاب دلوقتي.' : 'Could not load students.'}
                  </Notice>
                  <Button variant="secondary" onClick={() => dir.setRetry((v) => v + 1)}>
                    {ar ? 'إعادة المحاولة' : 'Retry'}
                  </Button>
                </div>
              ) : !dir.data ? (
                <StudentDirectorySkeleton label={ar ? 'جاري التحميل…' : 'Loading…'} />
              ) : (
                <>
                  <p className="inline-flex flex-wrap items-center gap-x-2 text-sm font-semibold tabular-nums text-muted">
                    <bdi>{ar ? 'صفحة' : 'Page'} {formatNumber(dir.cursors.length, ar)}</bdi>
                    <span aria-hidden="true" className="text-border-strong">|</span>
                    <bdi>{formatNumber(dir.data.students.length, ar)} {ar ? 'طالب' : 'students'}</bdi>
                  </p>

                  {!dir.data.students.length ? (
                    <div className="mt-4">
                      <EmptyState
                        text={
                          dir.search.trim()
                            ? ar
                              ? 'لا يوجد طلاب مطابقون لهذا البحث. جرّب اسمًا أو بريدًا إلكترونيًا آخر.'
                              : 'No students match this search. Try another name or email.'
                            : ar
                              ? 'لا يوجد طلاب مسجلون بعد.'
                              : 'No students are registered yet.'
                        }
                        action={
                          dir.search.trim() ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                dir.setSearch('');
                                dir.setCursors([null]);
                              }}
                            >
                              <span>{ar ? 'مسح البحث' : 'Clear search'}</span>
                            </Button>
                          ) : undefined
                        }
                      />
                    </div>
                  ) : (
                    <StudentDirectoryList
                      students={dir.data.students}
                      ar={ar}
                      activeStudentId={dir.activeStudentId}
                      openMenuId={dir.openMenuId}
                      parentStatus={dir.parentStatus}
                      statusNotice={dir.statusNotice}
                      onManage={(id) => dir.requestNavigation(id, 'profile')}
                      onToggleMenu={dir.toggleMenu}
                    />
                  )}

                  {dir.data.students.length && (dir.cursors.length > 1 || dir.data.nextCursor) ? (
                    <nav
                      aria-label={ar ? 'صفحات دليل الطلاب' : 'Student directory pages'}
                      className="mt-4 flex flex-wrap items-center gap-3 tabular-nums"
                    >
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={dir.cursors.length === 1}
                        disabledReason={{
                          ar: 'دي أول صفحة في قائمة الطلاب.',
                          en: 'You are on the first page of students.',
                        }}
                        onClick={() => dir.setCursors((c) => c.slice(0, -1))}
                      >
                        <IconArrowStart size={16} />
                        <span>{ar ? 'السابق' : 'Previous'}</span>
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!dir.data.nextCursor}
                        disabledReason={{
                          ar: 'مفيش صفحات تانية من الطلاب.',
                          en: 'There are no more pages of students.',
                        }}
                        onClick={() => dir.setCursors((c) => [...c, dir.data!.nextCursor])}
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

      {menuStudent ? (
        <StudentActionMenu
          student={menuStudent}
          position={dir.menuPos}
          ar={ar}
          parentBusy={dir.parentBusy === menuStudent.id}
          onClose={() => dir.setOpenMenuId(null)}
          onOpenDrawer={dir.requestNavigation}
          onParentWhatsApp={(s) => void dir.openParentWhatsApp(s)}
          onOpenParentLinks={setParentLinksStudent}
          onOpenAdjustWallet={setAdjustWalletStudent}
          onOpenResetPassword={setResetStudent}
        />
      ) : null}

      {activeStudent ? (
        <StudentDetailDrawer
          student={activeStudent}
          activeTab={dir.activeTab}
          ar={ar}
          codingEnabled={codingEnabled}
          hasChildDialogOpen={hasChildDialogOpen}
          parentBusy={dir.parentBusy === activeStudent.id}
          parentStatus={dir.parentStatus[activeStudent.id]}
          statusNotice={dir.statusNotice[activeStudent.id]}
          walletRefreshKey={walletRefreshKey}
          onNavigate={dir.requestNavigation}
          onParentWhatsApp={(s) => void dir.openParentWhatsApp(s)}
          onOpenParentLinks={setParentLinksStudent}
          onAdjustWallet={setAdjustWalletStudent}
          onResetPassword={setResetStudent}
          onStatusUpdated={dir.handleStatusUpdated}
        />
      ) : null}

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
          onClose={() => {
            setAdjustWalletStudent(null);
            setWalletRefreshKey((k) => k + 1);
          }}
        />
      ) : null}
      <ConfirmDialog
        open={dir.pendingSwitch !== null}
        title={ar ? 'تعديلات غير محفوظة' : 'Unsaved changes'}
        body={
          ar
            ? 'في تعديلات على بيانات الطالب لسه ما اتحفظتش وهتضيع لو كمّلت. متأكد؟'
            : 'Unsaved student details may be lost. Continue?'
        }
        confirmLabel={ar ? 'متابعة' : 'Continue'}
        cancelLabel={ar ? 'إلغاء' : 'Cancel'}
        onConfirm={() => {
          const next = dir.pendingSwitch;
          dir.setPendingSwitch(null);
          if (next) dir.applyNavigation(next.studentId, next.tab);
        }}
        onCancel={() => dir.setPendingSwitch(null)}
      />
    </main>
  );
}
