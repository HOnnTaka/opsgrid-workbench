import { useCallback, useEffect, useState } from 'react';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import type { TargetWorkbookSales } from '@shared/target-workbook';

export function useTargetWorkbookSales(snapshotVersion: string | undefined, isActive: boolean) {
  const [sales, setSales] = useState<TargetWorkbookSales>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!isActive || !snapshotVersion) return;
    const controller = new AbortController();
    setError(false);
    axiosForBackend.get<TargetWorkbookSales>('/api/daily-inventory/target-workbook-sales', {
      params: { version: snapshotVersion }, signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) {
        if (data.snapshotVersion === snapshotVersion) setSales(data);
        else setError(true);
      }
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [isActive, attempt, snapshotVersion]);

  return { sales: sales?.snapshotVersion === snapshotVersion ? sales : undefined, error, retry };
}
