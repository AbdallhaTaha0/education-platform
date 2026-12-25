import { Button } from '../../../components/ui/Button';
import { IconArrowEnd, IconArrowStart } from '../../../components/ui/Icons';
import { formatDateTime, formatNumber } from '../../../utils/format';
import { auditBadgeClass, formatAuditAction, formatAuditEntity } from './auditMeta';
import { type AuditRow } from './types';

function actorRoleMeta(role: string, ar: boolean): { label: string; cls: string } {
  const label =
    role === 'ADMIN'
      ? ar ? 'إدارة' : 'Admin'
      : role === 'STUDENT'
        ? ar ? 'طالب' : 'Student'
        : role === 'SYSTEM'
          ? ar ? 'النظام' : 'System'
          : ar ? 'غير معروف' : 'Unknown';
  const cls =
    role === 'ADMIN'
      ? 'bg-admin-selected text-admin'
      : role === 'SYSTEM'
        ? 'bg-primary/10 text-primary-strong'
        : 'bg-field text-muted';
  return { label, cls };
}

interface AuditEventsViewProps {
  ar: boolean;
  auditEvents: AuditRow[];
  auditBusy: boolean;
  auditCursors: Array<string | null>;
  auditNextCursor: string | null;
  onNewerPage: () => void;
  onOlderPage: () => void;
}

export function AuditEventsView({
  ar,
  auditEvents,
  auditBusy,
  auditCursors,
  auditNextCursor,
  onNewerPage,
  onOlderPage,
}: AuditEventsViewProps): JSX.Element {
  return (
    <>
      <ul className="space-y-2 sm:hidden">
        {auditEvents.map((ev) => {
          const actionInfo = formatAuditAction(ev.action, ar);
          const role = actorRoleMeta(ev.actor.role, ar);
          return (
            <li key={ev.id} className="rounded-xl border border-border bg-field/40 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span
                  title={ev.action}
                  className={`inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${auditBadgeClass(actionInfo.tone)}`}
                >
                  {actionInfo.label}
                </span>
                <span className="text-[11px] tabular-nums text-muted">
                  {formatDateTime(ev.createdAt, ar)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-semibold text-ink">{ev.actor.displayName}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${role.cls}`}>
                  {role.label}
                </span>
                <span className="text-muted">· {formatAuditEntity(ev.entityType, ar)}</span>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="-mx-2 hidden overflow-x-auto px-2 sm:block">
        <table className="w-full min-w-[600px] text-start text-xs sm:text-sm">
          <thead className="border-b border-border bg-field text-muted">
            <tr>
              <th className="whitespace-nowrap px-3 py-2.5 text-start font-bold">{ar ? 'العملية' : 'Action'}</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-start font-bold">{ar ? 'المسؤول' : 'Actor'}</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-start font-bold">{ar ? 'العنصر' : 'Entity'}</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-start font-bold">{ar ? 'التوقيت' : 'Time'}</th>
            </tr>
          </thead>
          <tbody className={`divide-y divide-border/70 transition-opacity ${auditBusy ? 'opacity-60' : 'opacity-100'}`}>
            {auditEvents.map((ev) => {
              const actionInfo = formatAuditAction(ev.action, ar);
              const role = actorRoleMeta(ev.actor.role, ar);
              return (
                <tr key={ev.id} className="hover:bg-field/40">
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span
                      title={ev.action}
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${auditBadgeClass(actionInfo.tone)}`}
                    >
                      {actionInfo.label}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-ink">{ev.actor.displayName}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${role.cls}`}>
                        {role.label}
                      </span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-medium text-muted">
                    {formatAuditEntity(ev.entityType, ar)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-muted">
                    {formatDateTime(ev.createdAt, ar)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {auditCursors.length > 1 || auditNextCursor ? (
        <nav
          aria-label={ar ? 'صفحات سجل العمليات' : 'Audit log pages'}
          className="mt-4 flex flex-wrap items-center gap-3 tabular-nums"
        >
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={auditCursors.length <= 1 || auditBusy}
            onClick={onNewerPage}
          >
            <IconArrowStart size={16} />
            <span>{ar ? 'الأحدث' : 'Newer'}</span>
          </Button>
          <span className="text-xs font-semibold text-muted">
            {ar
              ? `صفحة ${formatNumber(auditCursors.length, ar)}`
              : `Page ${formatNumber(auditCursors.length, ar)}`}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!auditNextCursor || auditBusy}
            onClick={onOlderPage}
          >
            <span>{ar ? 'الأقدم' : 'Older'}</span>
            <IconArrowEnd size={16} />
          </Button>
        </nav>
      ) : null}
    </>
  );
}
