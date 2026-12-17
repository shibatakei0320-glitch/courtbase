import { useCallback, useEffect, useState } from 'react';

import { upgradeCore } from '@/lib/rallyView';
import { getRally, saveRally, type RallyRecord } from '@/storage/rally';

import { useApp } from './app';

/** 端末内のラリー分析を1件読む */
export function useRally(id: string | undefined) {
  const { dataVersion, bumpData } = useApp();
  const [record, setRecord] = useState<RallyRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    if (!id) return;
    getRally(id).then((r) => {
      if (!alive) return;
      // 前の版のエンジンで保存した記録は、品質チェック第1回の条件で見直して表示する
      setRecord(r ? upgradeCore(r) : r);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [id, dataVersion]);

  const update = useCallback(
    async (next: RallyRecord) => {
      await saveRally(next);
      setRecord(next);
      bumpData();
    },
    [bumpData],
  );

  return { record, loading, update };
}
