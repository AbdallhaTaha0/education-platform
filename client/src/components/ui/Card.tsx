import type { HTMLAttributes, ReactNode } from 'react';

type CardTone = 'default' | 'admin' | 'elevated';
type CardPadding = 'none' | 'sm' | 'md' | 'lg';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  className?: string;
  elevated?: boolean;
  tone?: CardTone;
  padding?: CardPadding;
}

const TONES: Record<CardTone, string> = {
  default: 'border-border bg-surface',
  admin: 'border-admin-border bg-admin-surface',
  elevated: 'border-border-strong bg-elevated',
};

const PADDINGS: Record<CardPadding, string> = {
  none: 'p-0',
  sm: 'p-3.5 sm:p-4',
  md: 'p-4 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export function Card({
  children,
  className = '',
  elevated = false,
  tone = 'default',
  padding = 'md',
  ...rest
}: CardProps): JSX.Element {
  return (
    <div
      className={`rounded-card border ${PADDINGS[padding]} ${TONES[tone]} ${elevated ? 'shadow-lift' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}

export function Container({ children, id }: { children: ReactNode; id?: string }): JSX.Element {
  return (
    <div className="fayq-container mx-auto w-full max-w-content px-6 max-[480px]:px-4" id={id}>
      {children}
    </div>
  );
}
