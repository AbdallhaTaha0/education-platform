import { useEffect, useId, useRef, useState } from 'react';
import { useLang } from '../../i18n';

export interface FayqDatePickerProps {
  id?: string;
  name?: string;
  value: string; // YYYY-MM-DD or ''
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  testId?: string;
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function parseIsoDate(iso: string): { year: number; monthIndex: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const monthIndex = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  return { year, monthIndex, day };
}

function todayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function yesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Branded, zero-dependency, RTL-native FAYQ calendar date picker (YYYY-MM-DD).
 * Replaces Chrome's native OS calendar popup with a themed FAYQ popover,
 * Arabic/English month headers, and one-tap Today / Yesterday shortcuts.
 */
export function FayqDatePicker({
  id,
  name,
  value,
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  invalid = false,
  placeholder,
  ariaLabel,
  className = '',
  testId,
}: FayqDatePickerProps): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const autoId = useId();
  const triggerId = id ?? `fayq-date-${autoId}`;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

  const parsed = parseIsoDate(value);
  const initialDate = parsed
    ? new Date(parsed.year, parsed.monthIndex, 1)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  useEffect(() => {
    if (!open) return;
    const current = parseIsoDate(value);
    if (current) {
      setViewYear(current.year);
      setViewMonth(current.monthIndex);
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (event.key === 'Tab') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  function isOutOfRange(iso: string): boolean {
    if (min && iso < min) return true;
    if (max && iso > max) return true;
    return false;
  }

  function shiftMonth(delta: number): void {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  function pick(iso: string): void {
    if (isOutOfRange(iso)) return;
    onChange(iso);
    setOpen(false);
    triggerRef.current?.focus();
  }

  const monthLabel = new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(viewYear, viewMonth, 1));

  const displayLabel = parsed
    ? new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date(parsed.year, parsed.monthIndex, parsed.day))
    : placeholder ?? (ar ? 'يرجى اختيار التاريخ' : 'Select date…');

  // Saturday-first in Arabic (Sat=0..Fri=6), Sunday-first in English (Sun=0..Sat=6)
  const dayHeaders = ar
    ? ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج']
    : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const firstDowJs = new Date(viewYear, viewMonth, 1).getDay(); // 0=Sun..6=Sat
  const leadingBlanks = ar ? (firstDowJs + 1) % 7 : firstDowJs;
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const today = todayIso();
  const yesterday = yesterdayIso();

  return (
    <div ref={wrapRef} className={`relative min-w-0 ${className}`}>
      {name ? <input type="hidden" name={name} value={value} required={required} readOnly /> : null}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        disabled={disabled}
        data-testid={testId}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`flex min-h-[48px] w-full items-center justify-between gap-2.5 rounded-control border bg-field px-4 py-2.5 text-start text-base font-medium tabular-nums transition-[border-color,box-shadow] duration-[var(--duration-fast)] ease-[var(--ease-out)] focus:outline-2 focus:outline-transparent focus:ring-2 disabled:cursor-not-allowed disabled:bg-disabled disabled:text-muted ${
          invalid
            ? 'border-error-fg focus:border-error-fg focus:ring-error-fg/25'
            : open
              ? 'border-primary-strong ring-2 ring-primary/25'
              : 'border-border-strong hover:border-primary-strong/70 focus:border-primary-strong focus:ring-primary/25'
        }`}
      >
        <span className={`min-w-0 flex-1 truncate ${parsed ? 'text-ink' : 'text-muted'}`}>
          {displayLabel}
        </span>
        <svg
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 ${open ? 'text-primary-strong' : 'text-muted'}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label={ar ? 'اختيار التاريخ' : 'Choose date'}
          style={{ transformOrigin: ar ? 'top right' : 'top left' }}
          className="fayq-pop-in absolute start-0 top-[calc(100%+6px)] z-50 w-[300px] max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-surface p-3.5 shadow-lift"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label={ar ? 'الشهر السابق' : 'Previous month'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-field text-ink hover:border-primary-strong/60"
            >
              <svg className={`h-4 w-4 ${ar ? '' : 'rotate-180'}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 5l5 5-5 5" />
              </svg>
            </button>
            <span className="text-sm font-extrabold text-ink">{monthLabel}</span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label={ar ? 'الشهر التالي' : 'Next month'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-field text-ink hover:border-primary-strong/60"
            >
              <svg className={`h-4 w-4 ${ar ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 5l5 5-5 5" />
              </svg>
            </button>
          </div>

          <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
            {!isOutOfRange(today) ? (
              <button
                type="button"
                onClick={() => pick(today)}
                className="min-h-[32px] rounded-lg bg-selected px-2.5 py-1 text-xs font-bold text-primary-strong hover:brightness-95"
              >
                {ar ? 'اليوم' : 'Today'}
              </button>
            ) : null}
            {!isOutOfRange(yesterday) ? (
              <button
                type="button"
                onClick={() => pick(yesterday)}
                className="min-h-[32px] rounded-lg bg-elevated px-2.5 py-1 text-xs font-bold text-ink hover:bg-interactive"
              >
                {ar ? 'أمس' : 'Yesterday'}
              </button>
            ) : null}
            {!required && value ? (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className="ms-auto min-h-[32px] rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:text-ink"
              >
                {ar ? 'مسح' : 'Clear'}
              </button>
            ) : null}
          </div>

          <div className="mb-1.5 grid grid-cols-7 text-center text-[11px] font-bold text-muted">
            {dayHeaders.map((h) => (
              <span key={h}>{h}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold tabular-nums">
            {Array.from({ length: leadingBlanks }).map((_, i) => (
              <span key={`pad-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const day = i + 1;
              const iso = toIsoDate(viewYear, viewMonth, day);
              const selected = iso === value;
              const isToday = iso === today;
              const out = isOutOfRange(iso);
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={out}
                  aria-pressed={selected}
                  onClick={() => pick(iso)}
                  className={`flex h-10 w-full items-center justify-center rounded-lg transition-colors ${
                    out
                      ? 'cursor-not-allowed text-muted opacity-35'
                      : selected
                        ? 'bg-primary font-extrabold text-primary-ink'
                        : isToday
                          ? 'border border-primary-strong/60 bg-selected/60 font-bold text-primary-strong'
                          : 'text-ink hover:bg-elevated'
                  }`}
                >
                  {ar ? day.toLocaleString('ar-EG-u-nu-latn') : day}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
