import { useState } from 'react';
import { downloadOpsCsv } from './exportCsv';

export function useOpsExport(
  ar: boolean,
  onError: (message: string) => void,
  onClearError: () => void,
) {
  const [exportBusy, setExportBusy] = useState<string | null>(null);

  async function downloadExport(
    entity: string,
    paramsObj: Record<string, string | undefined> = {},
  ): Promise<void> {
    if (exportBusy) return;
    setExportBusy(entity);
    onClearError();
    try {
      await downloadOpsCsv(entity, paramsObj);
    } catch {
      onError(ar ? 'تعذّر تصدير ملف CSV حاليًا.' : 'Could not export CSV right now.');
    } finally {
      setExportBusy(null);
    }
  }

  return { exportBusy, downloadExport };
}
