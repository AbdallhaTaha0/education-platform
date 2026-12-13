import { useState } from 'react';

/** Image paths come from the platform API, never an arbitrary external URL. */
export function CourseCover({
  path,
  title,
  priority = false,
}: {
  path?: string | null;
  title: string;
  priority?: boolean;
}) {
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const base = (import.meta.env['VITE_API_BASE'] as string | undefined) || '/api';
  return (
    <div
      data-testid="course-cover"
      className="aspect-video overflow-hidden rounded-xl border border-border/60 bg-elevated"
    >
      {path && path !== failedPath ? (
        <img
          className="block size-full object-cover transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-[1.02]"
          src={`${base}${path}`}
          alt={title}
          width={1280}
          height={720}
          loading={priority ? 'eager' : 'lazy'}
          {...(priority ? ({ fetchpriority: 'high' } as Record<string, string>) : {})}
          decoding={priority ? 'sync' : 'async'}
          onError={() => setFailedPath(path)}
        />
      ) : (
        <div
          className="flex h-full items-center justify-between bg-[linear-gradient(135deg,var(--color-elevated),var(--color-surface))] p-6 text-muted"
          aria-hidden="true"
        >
          <span className="font-mono text-4xl font-bold tracking-tight text-primary-strong/80" dir="ltr">
            {'{ }'}
          </span>
          <b className="text-sm font-extrabold tracking-[0.16em] text-ink/75" dir="ltr">
            FAYQ
          </b>
        </div>
      )}
    </div>
  );
}
