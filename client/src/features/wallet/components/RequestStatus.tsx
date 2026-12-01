import { StatusBadge } from '../../../components/ui/Dialog';
import { useLang } from '../../../i18n';
import type { RechargeStatus } from '../types/models';

/** Request status with SVG icon + text (meaning never carried by color alone). */
export function RequestStatus({ status }: { status: RechargeStatus }): JSX.Element {
  const { t } = useLang();
  const label =
    status === 'PENDING'
      ? t.rechargePending
      : status === 'APPROVED'
        ? t.rechargeApproved
        : t.rechargeRejected;
  const tone =
    status === 'PENDING' ? 'pending' : status === 'APPROVED' ? 'success' : 'error';
  return <StatusBadge text={label} tone={tone} />;
}
