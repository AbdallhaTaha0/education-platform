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
  className?: string;
}

/** Accessible toggle button group for filtering lists and tables. */
export function FilterPills<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  className = '',
}: FilterPillsProps<T>): JSX.Element {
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
          variant={value === opt.value ? 'admin' : 'secondary'}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </Button>
      ))}
    </div>
  );
}
