/** 送信待ちの共有を送り直す（通信が戻ったとき・ホームを開いたとき） */
import type { ApiClient } from '@/api/client';
import type { CreateShareRequest } from '@/api/types';
import { addShareToRecord, listOutbox, removeOutbox } from '@/storage/analyses';

let running = false;

export async function flushOutbox(app: { api: ApiClient; token: string | null; bumpData: () => void }): Promise<number> {
  if (running || !app.token) return 0;
  running = true;
  let sent = 0;
  try {
    for (const item of await listOutbox()) {
      try {
        const res = await app.api.createShare(item.body as CreateShareRequest);
        await addShareToRecord(item.recordId, { id: res.id, at: new Date().toISOString() });
        await removeOutbox(item.id);
        sent++;
      } catch {
        break; // まだつながらない
      }
    }
  } finally {
    running = false;
  }
  if (sent) app.bumpData();
  return sent;
}
