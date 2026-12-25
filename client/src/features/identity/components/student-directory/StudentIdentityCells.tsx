import { StatusBadge } from '../../../../components/ui/Badge';
import { IconLock } from '../../../../components/ui/Icons';
import { studentInitials } from '../../pages/studentDirectoryHelpers';

export function StudentAvatar({ name, frozen }: { name: string; frozen: boolean }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold ${
        frozen
          ? 'border-error-fg/40 bg-error-bg text-error-fg'
          : 'border-admin-border bg-admin-selected text-admin'
      }`}
    >
      {studentInitials(name)}
    </span>
  );
}

export function StudentStatusBadge({
  studentId,
  frozen,
  ar,
}: {
  studentId: string;
  frozen: boolean;
  ar: boolean;
}): JSX.Element {
  if (frozen) {
    return (
      <StatusBadge
        tone="error"
        icon={<IconLock size={12} />}
        testId={`student-frozen-badge-${studentId}`}
      >
        {ar ? 'حساب مجمّد' : 'Frozen'}
      </StatusBadge>
    );
  }
  return (
    <StatusBadge tone="success" dot>
      {ar ? 'نشط' : 'Active'}
    </StatusBadge>
  );
}

export function IconDotsVertical(): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="12" cy="19" r="2" />
    </svg>
  );
}
