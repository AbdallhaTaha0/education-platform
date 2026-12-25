import { useRef } from 'react';
import { Button } from '../../../../components/ui/Button';
import { Drawer } from '../../../../components/ui/Drawer';
import { IconExternalLink } from '../../../../components/ui/Icons';
import { formatDate } from '../../../../utils/format';
import { StudentProfileForm } from '../StudentProfileForm';
import { nextDrawerTabOnKey, type StudentDrawerTab } from '../../pages/studentDirectoryHelpers';
import { StudentAvatar, StudentStatusBadge } from './StudentIdentityCells';
import { StudentSecurityTab } from './StudentSecurityTab';
import { StudentSubscriptionsTab } from './StudentSubscriptionsTab';
import { StudentWalletTab } from './StudentWalletTab';
import type { StudentRow } from './types';

interface StudentDetailDrawerProps {
  student: StudentRow;
  activeTab: StudentDrawerTab;
  ar: boolean;
  codingEnabled: boolean;
  hasChildDialogOpen: boolean;
  parentBusy: boolean;
  parentStatus?: string;
  statusNotice?: string;
  walletRefreshKey: number;
  onNavigate: (studentId: string | null, tab: StudentDrawerTab) => void;
  onParentWhatsApp: (student: StudentRow) => void;
  onOpenParentLinks: (student: { id: string; displayName: string }) => void;
  onAdjustWallet: (student: { id: string; displayName: string }) => void;
  onResetPassword: (student: StudentRow) => void;
  onStatusUpdated: (
    studentId: string,
    disabledAt: string | null,
    disabledReason: string | null,
    notice: string,
  ) => void;
}

export function StudentDetailDrawer({
  student,
  activeTab,
  ar,
  codingEnabled,
  hasChildDialogOpen,
  parentBusy,
  parentStatus,
  statusNotice,
  walletRefreshKey,
  onNavigate,
  onParentWhatsApp,
  onOpenParentLinks,
  onAdjustWallet,
  onResetPassword,
  onStatusUpdated,
}: StudentDetailDrawerProps): JSX.Element {
  const tabRefs = useRef<Partial<Record<StudentDrawerTab, HTMLButtonElement | null>>>({});

  const tabs: Array<{ id: StudentDrawerTab; label: string }> = [
    { id: 'profile', label: ar ? 'البيانات' : 'Details' },
    { id: 'subscriptions', label: ar ? 'الاشتراكات' : 'Access' },
    { id: 'wallet', label: ar ? 'المحفظة' : 'Wallet' },
    { id: 'security', label: ar ? 'الأمان والأجهزة' : 'Security' },
  ];

  const header = (
    <div className="flex min-w-0 items-start gap-3">
      <StudentAvatar name={student.displayName} frozen={Boolean(student.disabledAt)} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="student-drawer-title"
            data-dialog-initial
            tabIndex={-1}
            className="truncate rounded-md text-lg font-extrabold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {student.displayName}
          </h2>
          <StudentStatusBadge
            studentId={student.id}
            frozen={Boolean(student.disabledAt)}
            ar={ar}
          />
        </div>
        <p className="mt-0.5 truncate font-mono text-xs text-muted">
          <span dir="ltr">{student.email}</span>
          {student.phone ? (
            <>
              {' · '}
              <span dir="ltr" className="tabular-nums">{student.phone}</span>
            </>
          ) : null}
        </p>
        <p className="mt-0.5 text-xs tabular-nums text-muted">
          {ar ? 'انضم:' : 'Joined:'} {formatDate(student.createdAt, ar)}
        </p>
      </div>
    </div>
  );

  const subHeader = (
    <div
      role="tablist"
      aria-label={ar ? 'أقسام إدارة الطالب' : 'Student management sections'}
      className="flex shrink-0 items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-border px-4"
    >
      {tabs.map((tab) => {
        const selected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            id={`student-drawer-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={selected ? `student-drawer-panel-${tab.id}` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onNavigate(student.id, tab.id)}
            onKeyDown={(event) => {
              const next = nextDrawerTabOnKey(tab.id, event.key, ar);
              if (!next) return;
              event.preventDefault();
              onNavigate(student.id, next);
              tabRefs.current[next]?.focus();
            }}
            className={`min-h-[44px] shrink-0 border-b-2 px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus sm:text-sm ${
              selected ? 'border-admin text-admin' : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <Drawer
      open
      titleId="student-drawer-title"
      header={header}
      subHeader={subHeader}
      closeLabel={ar ? 'إغلاق لوحة الطالب' : 'Close student panel'}
      closeOnEscape={!hasChildDialogOpen}
      onClose={() => onNavigate(null, 'profile')}
    >
      {activeTab === 'profile' ? (
        <div
          id="student-drawer-panel-profile"
          role="tabpanel"
          aria-labelledby="student-drawer-tab-profile"
          className="space-y-4"
        >
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={parentBusy}
              onClick={() => onParentWhatsApp(student)}
            >
              <span>{ar ? 'واتساب ولي الأمر' : 'Parent WhatsApp'}</span>
              <IconExternalLink size={14} />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onOpenParentLinks({ id: student.id, displayName: student.displayName })}
            >
              <span>{ar ? 'رابط متابعة ولي الأمر' : 'Parent report link'}</span>
            </Button>
          </div>
          {parentStatus ? (
            <p role="status" className="text-xs font-semibold text-pending-fg">
              {parentStatus}
            </p>
          ) : null}
          <div className="border-t border-border/70 pt-3">
            <StudentProfileForm key={student.id} studentId={student.id} />
          </div>
        </div>
      ) : null}

      {activeTab === 'subscriptions' ? (
        <StudentSubscriptionsTab studentId={student.id} ar={ar} />
      ) : null}

      {activeTab === 'wallet' ? (
        <StudentWalletTab
          studentId={student.id}
          ar={ar}
          refreshKey={walletRefreshKey}
          onAdjustWallet={() => onAdjustWallet({ id: student.id, displayName: student.displayName })}
        />
      ) : null}

      {activeTab === 'security' ? (
        <StudentSecurityTab
          student={student}
          ar={ar}
          codingEnabled={codingEnabled}
          statusNotice={statusNotice}
          onResetPassword={() => onResetPassword(student)}
          onStatusUpdated={onStatusUpdated}
        />
      ) : null}
    </Drawer>
  );
}
