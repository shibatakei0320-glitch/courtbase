import { useCallback, useEffect, useState } from 'react';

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
      setRecord(r);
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
