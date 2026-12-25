import type { MouseEvent as ReactMouseEvent } from 'react';
import { Button } from '../../../../components/ui/Button';
import { IconUser } from '../../../../components/ui/Icons';
import {
  IconDotsVertical,
  StudentAvatar,
  StudentStatusBadge,
} from './StudentIdentityCells';
import { formatDate } from '../../../../utils/format';
import type { StudentRow } from './types';

interface StudentDirectoryListProps {
  students: StudentRow[];
  ar: boolean;
  activeStudentId: string | null;
  openMenuId: string | null;
  parentStatus: Record<string, string>;
  statusNotice: Record<string, string>;
  onManage: (studentId: string) => void;
  onToggleMenu: (event: ReactMouseEvent<HTMLButtonElement>, studentId: string) => void;
}

export function StudentDirectoryList({
  students,
  ar,
  activeStudentId,
  openMenuId,
  parentStatus,
  statusNotice,
  onManage,
  onToggleMenu,
}: StudentDirectoryListProps): JSX.Element {
  return (
    <>
      {/* Desktop: Compact Table */}
      <div className="my-4 hidden overflow-hidden rounded-2xl border border-border bg-surface md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start">
            <thead>
              <tr className="border-b border-border bg-field/70 text-xs font-bold text-muted">
                <th scope="col" className="px-4 py-3 text-start">{ar ? 'الطالب' : 'Student'}</th>
                <th scope="col" className="px-4 py-3 text-start">{ar ? 'التواصل' : 'Contact'}</th>
                <th scope="col" className="px-4 py-3 text-start">{ar ? 'الحالة' : 'Status'}</th>
                <th scope="col" className="px-4 py-3 text-start">{ar ? 'تاريخ الانضمام' : 'Joined'}</th>
                <th scope="col" className="px-4 py-3 text-end">{ar ? 'إجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {students.map((s) => {
                const isFrozen = Boolean(s.disabledAt);
                const isSelected = activeStudentId === s.id;
                return (
                  <tr
                    key={s.id}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-admin-surface'
                        : isFrozen
                          ? 'bg-error-bg/15 hover:bg-error-bg/25'
                          : 'hover:bg-field/50'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <StudentAvatar name={s.displayName} frozen={isFrozen} />
                        <div className="min-w-0">
                          <button
                            type="button"
                            title={s.displayName}
                            onClick={() => onManage(s.id)}
                            className="max-w-[240px] truncate rounded-md text-start text-sm font-extrabold text-ink transition-colors hover:text-admin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                          >
                            {s.displayName}
                          </button>
                          {isFrozen && s.disabledReason ? (
                            <p
                              title={s.disabledReason}
                              className="mt-0.5 max-w-[240px] truncate text-xs font-semibold text-error-fg"
                            >
                              {ar ? `السبب: ${s.disabledReason}` : `Reason: ${s.disabledReason}`}
                            </p>
                          ) : null}
                          {parentStatus[s.id] ? (
                            <p role="status" className="mt-0.5 text-xs font-semibold text-pending-fg">
                              {parentStatus[s.id]}
                            </p>
                          ) : null}
                          {statusNotice[s.id] ? (
                            <p role="status" className="mt-0.5 text-xs font-semibold text-primary-strong">
                              {statusNotice[s.id]}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-ink">
                        <span dir="ltr" className="block max-w-[240px] truncate">{s.email}</span>
                      </div>
                      {s.phone ? (
                        <div className="mt-0.5 font-mono text-xs tabular-nums text-muted">
                          <span dir="ltr">{s.phone}</span>
                        </div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <StudentStatusBadge studentId={s.id} frozen={isFrozen} ar={ar} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold tabular-nums text-muted">
                      {formatDate(s.createdAt, ar)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={isSelected ? 'admin' : 'primary'}
                          data-testid={`student-manage-btn-${s.id}`}
                          aria-haspopup="dialog"
                          aria-expanded={isSelected}
                          onClick={() => onManage(s.id)}
                        >
                          <IconUser size={14} />
                          <span>{ar ? 'إدارة' : 'Manage'}</span>
                        </Button>
                        <button
                          type="button"
                          data-action-menu-trigger
                          data-testid={`student-menu-btn-${s.id}`}
                          aria-label={ar ? `المزيد من الإجراءات للطالب ${s.displayName}` : `More actions for ${s.displayName}`}
                          aria-haspopup="menu"
                          aria-expanded={openMenuId === s.id}
                          aria-controls={openMenuId === s.id ? `student-menu-${s.id}` : undefined}
                          onClick={(e) => onToggleMenu(e, s.id)}
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-control border border-border bg-field text-ink transition-colors hover:border-admin-border hover:bg-admin-selected hover:text-admin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                          <IconDotsVertical />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile: Compact Stacked Rows */}
      <ul className="my-4 space-y-2.5 md:hidden">
        {students.map((s) => {
          const isFrozen = Boolean(s.disabledAt);
          const isSelected = activeStudentId === s.id;
          return (
            <li
              key={s.id}
              className={`rounded-2xl border p-3.5 transition-colors ${
                isSelected
                  ? 'border-admin-border bg-admin-surface'
                  : isFrozen
                    ? 'border-error-fg/50 bg-error-bg/20'
                    : 'border-border bg-surface'
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <StudentAvatar name={s.displayName} frozen={isFrozen} />
                  <div className="min-w-0">
                    <button
                      type="button"
                      title={s.displayName}
                      onClick={() => onManage(s.id)}
                      className="max-w-full truncate rounded-md text-start text-sm font-extrabold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    >
                      {s.displayName}
                    </button>
                    <p className="text-xs tabular-nums text-muted">
                      {ar ? 'انضم:' : 'Joined:'} {formatDate(s.createdAt, ar)}
                    </p>
                  </div>
                </div>
                <StudentStatusBadge studentId={s.id} frozen={isFrozen} ar={ar} />
              </div>

              <div className="mt-2.5 space-y-0.5 rounded-xl border border-border/70 bg-field/50 px-3 py-2 font-mono text-xs text-muted">
                <p dir="ltr" title={s.email} className="truncate text-ink">{s.email}</p>
                {s.phone ? <p dir="ltr" className="tabular-nums">{s.phone}</p> : null}
              </div>

              {isFrozen && s.disabledReason ? (
                <p className="mt-2 text-xs font-semibold text-error-fg">
                  {ar ? `السبب: ${s.disabledReason}` : `Reason: ${s.disabledReason}`}
                </p>
              ) : null}
              {parentStatus[s.id] ? (
                <p role="status" className="mt-2 text-xs font-semibold text-pending-fg">
                  {parentStatus[s.id]}
                </p>
              ) : null}
              {statusNotice[s.id] ? (
                <p role="status" className="mt-2 text-xs font-semibold text-primary-strong">
                  {statusNotice[s.id]}
                </p>
              ) : null}

              <div className="mt-3 flex items-center gap-2 border-t border-border/70 pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant={isSelected ? 'admin' : 'primary'}
                  className="min-h-[44px] flex-1"
                  aria-haspopup="dialog"
                  aria-expanded={isSelected}
                  onClick={() => onManage(s.id)}
                >
                  <IconUser size={15} />
                  <span>{ar ? 'إدارة الطالب' : 'Manage student'}</span>
                </Button>
                <button
                  type="button"
                  data-action-menu-trigger
                  aria-label={ar ? `المزيد من الإجراءات للطالب ${s.displayName}` : `More actions for ${s.displayName}`}
                  aria-haspopup="menu"
                  aria-expanded={openMenuId === s.id}
                  aria-controls={openMenuId === s.id ? `student-menu-${s.id}` : undefined}
                  onClick={(e) => onToggleMenu(e, s.id)}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-control border border-border bg-field text-ink transition-colors hover:border-admin-border hover:bg-admin-selected hover:text-admin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <IconDotsVertical />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
