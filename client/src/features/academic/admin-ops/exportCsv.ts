import { apiResponse } from '../../../auth';

export async function downloadOpsCsv(
  entity: string,
  paramsObj: Record<string, string | undefined> = {},
): Promise<void> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(paramsObj)) {
    if (v && v.trim()) params.set(k, v.trim());
  }
  const qs = params.toString();
  const res = await apiResponse(`/admin/ops/exports/${entity}${qs ? `?${qs}` : ''}`, {
    retryOnAuth: true,
    headers: { Accept: 'text/csv' },
  });
  if (!res.ok) throw new Error('EXPORT_FAILED');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `fayq-${entity}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
