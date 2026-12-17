/** 送信待ちの共有を送り直す（通信が戻ったとき・ホームを開いたとき） */
import { ApiError, type ApiClient } from '@/api/client';
import type { CreateShareRequest } from '@/api/types';
import { addShareToRecord, listOutbox, removeOutbox } from '@/storage/analyses';
import { addShareToRally } from '@/storage/rally';

let running = false;

export async function flushOutbox(app: { api: ApiClient; token: string | null; bumpData: () => void }): Promise<number> {
  if (running || !app.token) return 0;
  running = true;
  let sent = 0;
  try {
    for (const item of await listOutbox()) {
      try {
        const res = await app.api.createShare(item.body as CreateShareRequest);
        if (item.kind === 'rally') await addShareToRally(item.recordId, { id: res.id, at: new Date().toISOString() });
        else await addShareToRecord(item.recordId, { id: res.id, at: new Date().toISOString() });
        await removeOutbox(item.id);
        sent++;
      } catch (e) {
        // まだつながらない → 次の機会に。同意が無い・中身が不正などは送り直しても通らないので捨てる
        if (!(e instanceof ApiError) || e.code === 'network' || e.status >= 500) break;
        await removeOutbox(item.id);
      }
    }
  } finally {
    running = false;
  }
  if (sent) app.bumpData();
  return sent;
}
