import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../auth';
import { useLang } from '../../i18n';
import { IconSearch } from './Icons';
import { useModalKeyboard } from './useModalKeyboard';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  href: string;
}

interface StudentHit {
  id: string;
  displayName: string;
  email: string;
}

export function AdminCommandPalette(): JSX.Element | null {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState<StudentHit[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalKeyboard(open, () => setOpen(false), dialogRef);

  const routes = useMemo<CommandItem[]>(
    () => [
      { id: 'sum', label: ar ? 'نظرة عامة (الملخص)' : 'Summary', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/summary' },
      { id: 'stu', label: ar ? 'دليل الطلاب' : 'Students directory', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/students' },
      { id: 'rch', label: ar ? 'طلبات الشحن والتحويلات' : 'Recharge requests', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/recharge' },
      { id: 'rev', label: ar ? 'واجبات بانتظار المراجعة' : 'Pending homework reviews', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/reviews' },
      { id: 'crs', label: ar ? 'إدارة الكورسات' : 'Manage courses', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/catalog' },
      { id: 'pkg', label: ar ? 'باقات الشهور' : 'Monthly packages', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/packages' },
      { id: 'cpn', label: ar ? 'كوبونات الخصم' : 'Discount coupons', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/coupons' },
      { id: 'ann', label: ar ? 'إرسال إعلان جماعي' : 'Broadcast announcement', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/announcements' },
      { id: 'anl', label: ar ? 'الإحصائيات والتصدير' : 'Analytics & exports', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/analytics' },
      { id: 'sec', label: ar ? 'رادار مشاركة الحسابات والأمان' : 'Account-sharing security radar', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/analytics?tab=security' },
      { id: 'rsk', label: ar ? 'رادار الطلاب المعرّضين للانقطاع' : 'At-risk student radar', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/analytics?tab=at-risk' },
      { id: 'aud', label: ar ? 'سجل التدقيق' : 'Audit log', group: ar ? 'صفحات الإدارة' : 'Admin pages', href: '#/admin/audit' },
    ],
    [ar],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((prev) => !prev);
      } else if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setStudents([]);
      setActiveIdx(0);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setStudents([]);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      void apiFetch<{ data?: { students?: StudentHit[] } }>(
        `/admin/students?limit=5&q=${encodeURIComponent(q)}`,
        { retryOnAuth: true },
      )
        .then((res) => {
          if (live) setStudents(res.data?.students ?? []);
        })
        .catch(() => {
          if (live) setStudents([]);
        });
    }, 220);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filteredRoutes = q ? routes.filter((r) => r.label.toLowerCase().includes(q) || r.href.toLowerCase().includes(q)) : routes;
  const studentItems: CommandItem[] = students.map((s) => ({
    id: `student-${s.id}`,
    label: `${s.displayName} (${s.email})`,
    group: ar ? 'الطلاب' : 'Students',
    href: '#/admin/students',
  }));
  const all = [...studentItems, ...filteredRoutes];

  function jump(href: string): void {
    setOpen(false);
    window.location.hash = href;
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-scrim px-4 pt-[12vh] backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={ar ? 'بحث سريع في الإدارة' : 'Admin quick search'}
      onClick={() => setOpen(false)}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-[540px] overflow-hidden rounded-2xl border border-border-strong bg-elevated shadow-lift focus-visible:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4 focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary/40">
          <IconSearch size={17} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            data-dialog-initial
            type="text"
            aria-label={ar ? 'ابحث عن صفحة أو طالب' : 'Search admin pages or students'}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && all.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i + 1) % all.length);
              } else if (e.key === 'ArrowUp' && all.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i - 1 + all.length) % all.length);
              } else if (e.key === 'Enter' && all[activeIdx]) {
                e.preventDefault();
                jump(all[activeIdx].href);
              }
            }}
            placeholder={ar ? 'ابحث عن صفحة أو طالب… (Esc للإغلاق)' : 'Jump to admin page or student… (Esc to close)'}
            className="min-h-[50px] w-full bg-transparent text-sm text-ink placeholder:text-muted focus-visible:outline-none"
          />
          <kbd className="hidden shrink-0 rounded border border-border-strong bg-surface px-1.5 py-0.5 font-mono text-[11px] font-bold text-muted sm:inline">
            Esc
          </kbd>
        </div>
        <ul className="max-h-[55vh] overflow-y-auto py-1.5">
          {all.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm text-muted">
              {ar ? 'لا توجد نتائج مطابقة.' : 'No matching results.'}
            </li>
          ) : (
            all.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => jump(item.href)}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2 text-start text-sm font-semibold text-ink transition-colors hover:bg-admin-selected focus-visible:bg-admin-selected focus-visible:outline-none ${
                    idx === activeIdx ? 'bg-admin-selected' : ''
                  }`}
                >
                  <span className="min-w-0 truncate">{item.label}</span>
                  <span className="shrink-0 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-bold text-muted">
                    {item.group}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
