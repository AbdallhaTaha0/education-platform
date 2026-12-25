import { useState } from 'react';

const FALLBACK_MOTIFS = [
  { glyph: '{ }', bg: 'bg-[radial-gradient(circle_at_18%_25%,rgba(0,229,245,0.18),transparent_58%),linear-gradient(135deg,#12222c,#0d151d)]' },
  { glyph: '</>', bg: 'bg-[radial-gradient(circle_at_80%_25%,rgba(56,189,248,0.18),transparent_58%),linear-gradient(135deg,#131e2c,#0d151d)]' },
  { glyph: 'AI()', bg: 'bg-[radial-gradient(circle_at_25%_80%,rgba(45,212,191,0.18),transparent_58%),linear-gradient(135deg,#102527,#0d151d)]' },
  { glyph: '=>', bg: 'bg-[radial-gradient(circle_at_75%_75%,rgba(0,229,245,0.15),transparent_58%),linear-gradient(135deg,#17202b,#0d151d)]' },
] as const;

/** Image paths come from the platform API, never an arbitrary external URL. */
export function CourseCover({
  path,
  title,
  subtitle,
  priority = false,
  className = '',
}: {
  path?: string | null;
  title: string;
  subtitle?: string | null;
  priority?: boolean;
  className?: string;
}) {
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const base = (import.meta.env['VITE_API_BASE'] as string | undefined) || '/api';
  const hasImage = Boolean(path && path !== failedPath);
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  const motif = FALLBACK_MOTIFS[hash % FALLBACK_MOTIFS.length]!;
  return (
    <div
      data-testid="course-cover"
      className={`${hasImage ? (className ? 'w-full' : 'aspect-video w-full') : className ? 'w-full' : 'h-24 sm:h-28 w-full'} overflow-hidden rounded-xl border border-border/60 bg-elevated ${className}`}
    >
      {hasImage && path ? (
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
          className={`flex h-full items-center justify-between gap-3 ${motif.bg} px-5 py-3 text-muted`}
          aria-hidden="true"
        >
          <span className="font-mono text-2xl font-extrabold tracking-tight text-primary-strong" dir="ltr">
            {motif.glyph}
          </span>
          <span className="truncate text-xs font-extrabold tracking-wide text-ink/80">
            {subtitle || 'FAYQ'}
          </span>
        </div>
      )}
    </div>
  );
}
