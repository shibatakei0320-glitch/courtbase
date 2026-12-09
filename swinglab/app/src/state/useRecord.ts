import { useCallback, useEffect, useState } from 'react';

import { getAnalysis, saveAnalysis } from '@/storage/analyses';
import type { AnalysisRecord } from '@/storage/types';

import { useApp } from './app';

/** 端末内の解析を1件読む */
export function useRecord(id: string | undefined) {
  const { dataVersion, bumpData } = useApp();
  const [record, setRecord] = useState<AnalysisRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    if (!id) return;
    getAnalysis(id).then((r) => {
      if (!alive) return;
      setRecord(r);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [id, dataVersion]);

  const update = useCallback(
    async (next: AnalysisRecord) => {
      await saveAnalysis(next);
      setRecord(next);
      bumpData();
    },
    [bumpData],
  );

  return { record, loading, update };
}
