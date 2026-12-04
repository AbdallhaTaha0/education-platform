import type { HTMLAttributes, ReactNode } from 'react';

type CardTone = 'default' | 'admin' | 'elevated';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  className?: string;
  elevated?: boolean;
  tone?: CardTone;
}

const TONES: Record<CardTone, string> = {
  default: 'border-border bg-surface',
  admin: 'border-admin-border bg-admin-surface',
  elevated: 'border-border-strong bg-elevated',
};

export function Card({
  children,
  className = '',
  elevated = false,
  tone = 'default',
  ...rest
}: CardProps): JSX.Element {
  return (
    <div
      className={`rounded-card border p-4 sm:p-6 ${TONES[tone]} ${elevated ? 'shadow-lift' : ''} ${className}`.trim()}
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
