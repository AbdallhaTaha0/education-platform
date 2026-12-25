import {
  ActionMenu,
  ActionMenuItem,
  ActionMenuSection,
  type ActionMenuPosition,
} from '../../../../components/ui/ActionMenu';
import { IconExternalLink, IconLock } from '../../../../components/ui/Icons';
import type { StudentDrawerTab } from '../../pages/studentDirectoryHelpers';
import type { StudentRow } from './types';

interface StudentActionMenuProps {
  student: StudentRow;
  position: ActionMenuPosition;
  ar: boolean;
  parentBusy: boolean;
  onClose: () => void;
  onOpenDrawer: (studentId: string, tab: StudentDrawerTab) => void;
  onParentWhatsApp: (student: StudentRow) => void;
  onOpenParentLinks: (student: { id: string; displayName: string }) => void;
  onOpenAdjustWallet: (student: { id: string; displayName: string }) => void;
  onOpenResetPassword: (student: StudentRow) => void;
}

export function StudentActionMenu({
  student,
  position,
  ar,
  parentBusy,
  onClose,
  onOpenDrawer,
  onParentWhatsApp,
  onOpenParentLinks,
  onOpenAdjustWallet,
  onOpenResetPassword,
}: StudentActionMenuProps): JSX.Element {
  return (
    <ActionMenu
      id={`student-menu-${student.id}`}
      open
      position={position}
      ariaLabel={ar ? `إجراءات الطالب ${student.displayName}` : `Actions for ${student.displayName}`}
      onClose={onClose}
    >
      <ActionMenuSection label={ar ? 'التواصل مع ولي الأمر' : 'Parent'}>
        <ActionMenuItem
          testId={`student-parent-wa-${student.id}`}
          disabled={parentBusy}
          className="justify-between"
          onClick={() => {
            onClose();
            onParentWhatsApp(student);
          }}
        >
          <span>{ar ? 'واتساب ولي الأمر' : 'Parent WhatsApp'}</span>
          <IconExternalLink size={14} />
        </ActionMenuItem>
        <ActionMenuItem
          onClick={() => {
            onClose();
            onOpenParentLinks({ id: student.id, displayName: student.displayName });
          }}
        >
          <span>{ar ? 'رابط متابعة ولي الأمر' : 'Parent report link'}</span>
        </ActionMenuItem>
      </ActionMenuSection>

      <ActionMenuSection label={ar ? 'الإدارة والمالية' : 'Management & Finance'} separated>
        <ActionMenuItem
          testId={`student-grant-btn-${student.id}`}
          onClick={() => onOpenDrawer(student.id, 'subscriptions')}
        >
          <span>{ar ? 'الاشتراكات والمنح' : 'Access & grants'}</span>
        </ActionMenuItem>
        <ActionMenuItem
          testId={`student-wallet-btn-${student.id}`}
          onClick={() => onOpenDrawer(student.id, 'wallet')}
        >
          <span>{ar ? 'المحفظة والمشتريات' : 'Wallet (read-only)'}</span>
        </ActionMenuItem>
        <ActionMenuItem
          onClick={() => {
            onClose();
            onOpenAdjustWallet({ id: student.id, displayName: student.displayName });
          }}
        >
          <span>{ar ? 'تعديل الرصيد' : 'Adjust wallet'}</span>
        </ActionMenuItem>
        <ActionMenuItem onClick={() => onOpenDrawer(student.id, 'security')}>
          <span>{ar ? 'الأجهزة المسجّلة' : 'Devices'}</span>
        </ActionMenuItem>
      </ActionMenuSection>

      <ActionMenuSection label={ar ? 'الأمان' : 'Security'} separated>
        <ActionMenuItem
          testId={`student-reset-password-${student.id}`}
          className="font-semibold text-pending-fg"
          onClick={() => {
            onClose();
            onOpenResetPassword(student);
          }}
        >
          <span>{ar ? 'إعادة تعيين كلمة المرور' : 'Reset password'}</span>
        </ActionMenuItem>
        <ActionMenuItem
          testId={`student-status-btn-${student.id}`}
          className={`font-semibold ${student.disabledAt ? 'text-success-fg' : 'text-error-fg'}`}
          onClick={() => onOpenDrawer(student.id, 'security')}
        >
          <IconLock size={14} />
          <span>
            {student.disabledAt
              ? ar ? 'إعادة تفعيل الحساب' : 'Re-enable account'
              : ar ? 'تجميد الحساب' : 'Freeze account'}
          </span>
        </ActionMenuItem>
      </ActionMenuSection>
    </ActionMenu>
  );
}
