/** 共有1件（S15・スレッドのビューア）。最後に取れた内容を端末に置き、オフラインでも開けるようにする */
import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '@/api/client';
import type { ShareDetail } from '@/api/types';
import { readJson, removeKey, writeJson } from '@/storage/kv';

import { useApp } from './app';

export type ShareState = {
  detail: ShareDetail | null;
  loading: boolean;
  /** 404：取り消された・見る権限がない */
  gone: boolean;
  offline: boolean;
  error: unknown;
  reload: () => Promise<void>;
};

const key = (id: string) => `share-${id}`;

export function useShare(id: string | undefined): ShareState {
  const { api, token } = useApp();
  const [detail, setDetail] = useState<ShareDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [gone, setGone] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const reload = useCallback(async () => {
    if (!id || !token) return;
    try {
      const d = await api.getShare(id);
      setDetail(d);
      setOffline(false);
      setGone(false);
      setError(null);
      await writeJson(key(id), d);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'not_found' || e.status === 404)) {
        setGone(true);
        setDetail(null);
        await removeKey(key(id));
      } else {
        const cached = await readJson<ShareDetail>(key(id));
        if (cached) {
          setDetail(cached);
          setOffline(true);
        }
        setError(e);
      }
    } finally {
      setLoading(false);
    }
  }, [api, id, token]);

  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  return { detail, loading: loading && !!id && !!token, gone, offline, error, reload };
}
