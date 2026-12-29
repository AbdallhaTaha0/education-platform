import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

export interface FayqSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface FayqSelectProps {
  id?: string;
  name?: string;
  value: string;
  options: readonly FayqSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  className?: string;
  size?: 'sm' | 'md';
  testId?: string;
}

/**
 * Branded, keyboard-accessible, RTL-native FAYQ dropdown select.
 * Matches FAYQ obsidian/cyan/ice design tokens in both light and dark modes
 * with rotating chevron, floating rounded popover, and active checkmark.
 */
export function FayqSelect({
  id,
  name,
  value,
  options,
  onChange,
  placeholder,
  disabled = false,
  required = false,
  invalid = false,
  ariaLabel,
  ariaDescribedBy,
  className = '',
  size = 'md',
  testId,
}: FayqSelectProps): JSX.Element {
  const autoId = useId();
  const triggerId = id ?? `fayq-select-${autoId}`;
  const listboxId = `${triggerId}-listbox`;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;
  const displayLabel = selectedOption?.label ?? placeholder ?? '';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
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

  function openMenu(): void {
    if (disabled) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }

  function selectOption(opt: FayqSelectOption): void {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function moveActive(delta: number): void {
    if (options.length === 0) return;
    let next = activeIndex < 0 ? 0 : activeIndex;
    for (let step = 0; step < options.length; step += 1) {
      next = (next + delta + options.length) % options.length;
      if (!options[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (disabled) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) openMenu();
      else moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) openMenu();
      else moveActive(-1);
    } else if (event.key === 'Home' && open) {
      event.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (event.key === 'End' && open) {
      event.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else if (activeIndex >= 0 && options[activeIndex]) {
        selectOption(options[activeIndex]);
      }
    }
  }

  const sizeClass =
    size === 'sm'
      ? 'min-h-[44px] px-3 py-1.5 text-sm'
      : 'min-h-[48px] px-4 py-2.5 text-base';

  return (
    <div ref={wrapRef} className={`relative min-w-0 ${className}`}>
      {name ? (
        <input type="hidden" name={name} value={value} required={required} readOnly />
      ) : null}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        disabled={disabled}
        data-testid={testId}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
        aria-invalid={invalid || undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`flex w-full items-center justify-between gap-2.5 rounded-control border bg-field text-start font-medium text-ink transition-[border-color,box-shadow] duration-[var(--duration-fast)] ease-[var(--ease-out)] focus:outline-2 focus:outline-transparent focus:ring-2 disabled:cursor-not-allowed disabled:bg-disabled disabled:text-muted ${sizeClass} ${
          invalid
            ? 'border-error-fg focus:border-error-fg focus:ring-error-fg/25'
            : open
              ? 'border-primary-strong ring-2 ring-primary/25'
              : 'border-border-strong hover:border-primary-strong/70 focus:border-primary-strong focus:ring-primary/25'
        }`}
      >
        <span className={`min-w-0 flex-1 truncate ${selectedOption ? 'text-ink' : 'text-muted'}`}>
          {displayLabel}
        </span>
        <svg
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 transition-transform duration-[var(--duration-fast)] ease-[var(--ease-out)] ${
            open ? 'rotate-180 text-primary-strong' : 'text-muted'
          }`}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 7.5L10 12.5L15 7.5" />
        </svg>
      </button>

      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={triggerId}
          className="fayq-pop-in absolute inset-x-0 top-[calc(100%+6px)] z-50 max-h-64 overflow-y-auto rounded-2xl border border-border bg-surface p-1.5 shadow-lift"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isActive = idx === activeIndex;
            return (
              <button
                key={`${opt.value}-${idx}`}
                id={`${listboxId}-opt-${idx}`}
                type="button"
                role="option"
                tabIndex={-1}
                disabled={opt.disabled}
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => selectOption(opt)}
                className={`flex min-h-[42px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-start text-sm transition-colors duration-[var(--duration-fast)] ${
                  opt.disabled
                    ? 'cursor-not-allowed text-muted opacity-50'
                    : isSelected
                      ? 'bg-selected font-bold text-primary-strong'
                      : isActive
                        ? 'bg-elevated font-semibold text-ink'
                        : 'font-medium text-ink hover:bg-elevated'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                {isSelected ? (
                  <svg
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-primary-strong"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M4.5 10.5L8.2 14.2L15.5 6.8" />
                  </svg>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
