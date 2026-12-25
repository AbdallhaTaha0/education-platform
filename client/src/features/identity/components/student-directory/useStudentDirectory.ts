import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { apiFetch, apiResponse } from '../../../../auth';
import type { ActionMenuPosition } from '../../../../components/ui/ActionMenu';
import { buildParentWhatsAppUrl, type StudentDrawerTab } from '../../pages/studentDirectoryHelpers';
import type { StudentPageData, StudentRow } from './types';

export function useStudentDirectory(ar: boolean, isAdmin: boolean) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const [data, setData] = useState<StudentPageData | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  const [activeStudentId, setActiveStudentId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StudentDrawerTab>('profile');
  const [pendingSwitch, setPendingSwitch] = useState<{
    studentId: string | null;
    tab: StudentDrawerTab;
  } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<ActionMenuPosition>({ top: 0, left: 0 });

  const [parentStatus, setParentStatus] = useState<Record<string, string>>({});
  const [parentBusy, setParentBusy] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<Record<string, string>>({});
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');

  const cursor = cursors[cursors.length - 1];

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    setData(null);
    setError(false);
    setOpenMenuId(null);
    const delay = search.trim() ? 250 : 0;
    const timer = setTimeout(() => {
      void apiFetch<{ data: StudentPageData }>(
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
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, statusFilter, cursor, retry, isAdmin]);

  function applyNavigation(studentId: string | null, tab: StudentDrawerTab): void {
    setActiveStudentId(studentId);
    setActiveTab(tab);
    setOpenMenuId(null);
  }

  function requestNavigation(studentId: string | null, tab: StudentDrawerTab): void {
    const leavingProfile =
      activeStudentId !== null &&
      activeTab === 'profile' &&
      (studentId !== activeStudentId || tab !== 'profile');
    const isDirty = Boolean(
      document.querySelector('[data-testid=student-profile-form][data-dirty=true]'),
    );
    if (leavingProfile && isDirty) {
      setOpenMenuId(null);
      setPendingSwitch({ studentId, tab });
      return;
    }
    applyNavigation(studentId, tab);
  }

  function toggleMenu(event: ReactMouseEvent<HTMLButtonElement>, studentId: string): void {
    event.stopPropagation();
    if (openMenuId === studentId) {
      setOpenMenuId(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 236;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.left));
    setMenuPos({ top: rect.bottom + 6, left, anchorTop: rect.top });
    setOpenMenuId(studentId);
  }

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

  async function openParentWhatsApp(student: StudentRow): Promise<void> {
    if (parentBusy) return;
    setParentBusy(student.id);
    setParentStatus((old) => ({ ...old, [student.id]: '' }));
    try {
      const res = await apiFetch<{ data: { parentPhone?: string | null } }>(
        `/admin/students/${student.id}/profile`,
      );
      const url = buildParentWhatsAppUrl(res.data.parentPhone ?? '', student.displayName, ar);
      if (!url) {
        setParentStatus((old) => ({
          ...old,
          [student.id]: ar
            ? 'رقم ولي الأمر مش مسجّل للطالب ده — افتح «البيانات» لإضافته.'
            : 'No parent phone recorded — open Details to add it.',
        }));
        return;
      }
      window.open(url, '_blank', 'noopener,noreferrer');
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

  function handleStatusUpdated(
    studentId: string,
    disabledAt: string | null,
    disabledReason: string | null,
    notice: string,
  ): void {
    setData((old) =>
      old
        ? {
            ...old,
            students: old.students.map((s) =>
              s.id === studentId ? { ...s, disabledAt, disabledReason } : s,
            ),
          }
        : old,
    );
    setStatusNotice((old) => ({ ...old, [studentId]: notice }));
  }

  return {
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    cursors,
    setCursors,
    data,
    error,
    setRetry,
    activeStudentId,
    activeTab,
    pendingSwitch,
    setPendingSwitch,
    openMenuId,
    setOpenMenuId,
    menuPos,
    parentStatus,
    parentBusy,
    statusNotice,
    exportBusy,
    exportError,
    applyNavigation,
    requestNavigation,
    toggleMenu,
    exportCsv,
    openParentWhatsApp,
    handleStatusUpdated,
  };
}
