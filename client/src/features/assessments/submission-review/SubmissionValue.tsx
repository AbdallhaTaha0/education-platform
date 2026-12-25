import type { ReactNode } from 'react';

export function SubmissionValue({
  value,
  ar,
  depth = 0,
}: {
  value: unknown;
  ar: boolean;
  depth?: number;
}): ReactNode {
  if (value === null || value === undefined) return <span className="text-muted">—</span>;
  if (depth > 5) {
    return (
      <span className="text-muted">
        {ar ? 'تفاصيل أكتر موجودة في البيانات الخام تحت' : 'More detail in raw data below'}
      </span>
    );
  }
  if (Array.isArray(value)) {
    return value.length ? (
      <ol className="list-decimal space-y-2 ps-5">
        {value.map((entry, index) => (
          <li key={index}>
            <SubmissionValue value={entry} ar={ar} depth={depth + 1} />
          </li>
        ))}
      </ol>
    ) : (
      <span className="text-muted">{ar ? 'مفيش عناصر' : 'No items'}</span>
    );
  }
  if (typeof value === 'object') {
    return (
      <dl className="space-y-2">
        {Object.entries(value).map(([key, entry]) => (
          <div key={key} className="rounded-control border border-border bg-field/40 p-2.5">
            <dt className="text-xs font-bold text-muted">
              {key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')}
            </dt>
            <dd className="mt-1 min-w-0">
              <SubmissionValue value={entry} ar={ar} depth={depth + 1} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  if (typeof value === 'boolean') return <span>{value ? (ar ? 'نعم' : 'Yes') : ar ? 'لا' : 'No'}</span>;
  return (
    <span
      dir={typeof value === 'string' && /[A-Za-z0-9{}();=]/.test(value) ? 'ltr' : undefined}
      className="whitespace-pre-wrap break-words tabular-nums"
    >
      {String(value)}
    </span>
  );
}
