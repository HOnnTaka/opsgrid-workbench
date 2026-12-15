import { useCallback, useEffect, useRef, useState } from 'react';
import { tStatic, tdStatic } from '@/i18n';
import { loadAllocationMaintenanceData, type AllocationMaintenanceData } from './allocation-maintenance-data';
import type { MaintainedColorRatio } from './allocation-config-service';

export function useAllocationMaintenanceData(isActive: boolean) {
  const [data, setData] = useState<AllocationMaintenanceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestRef = useRef(0);

  const reload = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const next = await loadAllocationMaintenanceData();
      if (request !== requestRef.current) return false;
      setData(next);
      return next;
    } catch (cause) {
      if (request !== requestRef.current) return false;
      setError(
        cause instanceof Error && cause.message
          ? tdStatic(cause.message)
          : tStatic('比例维护数据读取失败', 'Failed to load ratio maintenance data'),
      );
      throw cause;
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, []);

  // 保存服务已核验数据库回读，直接安装权威回执，避免保存后再读取整包造成竞态。
  const acceptSavedColors = useCallback((receipts: MaintainedColorRatio[]) => {
    requestRef.current += 1;
    setLoading(false);
    setData((previous) => {
      if (!previous) return previous;
      const key = (row: MaintainedColorRatio) => JSON.stringify([row.country, row.spu.toLowerCase(), row.color]);
      const savedKeys = new Set(receipts.map(key));
      return { ...previous, colors: [...previous.colors.filter((row) => !savedKeys.has(key(row))), ...receipts] };
    });
  }, []);

  useEffect(() => {
    if (!isActive) return;
    void reload().catch(() => { /* 失败状态由页面显示，并提供重试。 */ });
    return () => { requestRef.current += 1; };
  }, [isActive, reload]);

  return { data, error, loading, reload, acceptSavedColors };
}
