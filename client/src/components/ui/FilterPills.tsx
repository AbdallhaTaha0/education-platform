import { Button } from './Button';

export interface FilterPillOption<T extends string> {
  value: T;
  label: string;
}

interface FilterPillsProps<T extends string> {
  ariaLabel: string;
  options: ReadonlyArray<FilterPillOption<T>>;
  value: T;
  onChange: (value: T) => void;
  tone?: 'admin' | 'student';
  className?: string;
}

/** Accessible toggle button group for filtering lists and tables. */
export function FilterPills<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  tone = 'admin',
  className = '',
}: FilterPillsProps<T>): JSX.Element {
  const activeVariant = tone === 'student' ? 'primary' : 'admin';
  return (
    <div
      className={`flex flex-wrap items-center gap-2 ${className}`}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((opt) => (
        <Button
          key={opt.value}
          type="button"
          size="sm"
          variant={value === opt.value ? activeVariant : 'secondary'}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </Button>
      ))}
    </div>
  );
}
