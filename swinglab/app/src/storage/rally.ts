/**
 * 端末内のラリー分析（rally-spec §6.2）。スイング解析と同じ保存の方式（kv.ts）で、別のキーに置く。
 * - rally-index.json：一覧の要約、rally-<id>.json：本体（球ごとの記録・まとめ・軌跡）
 * - 動画はアプリ領域にコピーしたもの（swinglab-clips/）だけを指す。外には送らない。
 * - 「SwingLabのデータを削除」（wipeKeys.ts の rally- の前置き）で、本体・一覧・動画のコピーが消える。
 * - コーチの端末の会員のラリーは30日で消す（スイング解析と同じ）。
 */
import type { Hand } from '../analysis/types';
import type { RallyCore } from '../lib/rallyView';
import type { RallySummary } from '../rally';
import { deleteFileUri, readJson, removeKey, writeJson } from './kv';
import { COACH_RETENTION_DAYS, type LocalShare, type Subject } from './types';

export const RALLY_INDEX = 'rally-index';
const recKey = (id: string) => `rally-${id}`;

export type RallyMeta = {
  id: string;
  kind: 'rally';
  createdAt: string;
  recordedAt: string;
  subject: Subject;
  device: 'member' | 'coach' | 'guest';
  hand: Hand;
  /** lowQuality は品質チェック第1回の後の記録だけ（打った球を見分けられなかったラリーの数） */
  summary: Pick<RallySummary, 'selfShots' | 'deep' | 'speed'> & { lowQuality?: RallySummary['lowQuality'] };
  courtSource: 'auto' | 'manual';
  shares: LocalShare[];
  bytes?: number;
};

export type RallyRecord = Omit<RallyMeta, 'summary'> &
  RallyCore & {
    video: { localUri: string | null; fps: number; width: number; height: number; duration: number; range: { start: number; end: number } };
    /** 「静止画を残す」で選んだ時刻（解析範囲の始まりからの秒）。画像は共有のときに作る */
    stillCandidates: { t: number }[];
    linkedSwingAnalyses: { shotSeq: number; analysisId: string }[];
  };

export function rallyMetaOf(rec: RallyRecord, bytes?: number): RallyMeta {
  return {
    id: rec.id,
    kind: 'rally',
    createdAt: rec.createdAt,
    recordedAt: rec.recordedAt,
    subject: rec.subject,
    device: rec.device,
    hand: rec.hand,
    summary: { selfShots: rec.summary.selfShots, deep: rec.summary.deep, speed: rec.summary.speed, ...(rec.summary.lowQuality ? { lowQuality: rec.summary.lowQuality } : {}) },
    courtSource: rec.court.source,
    shares: rec.shares,
    bytes: bytes ?? rec.bytes,
  };
}

export function rallyExpiredForCoach(m: Pick<RallyMeta, 'device' | 'subject' | 'createdAt'>, now: Date = new Date()): boolean {
  if (m.device !== 'coach' || m.subject.kind === 'self') return false;
  return now.getTime() - new Date(m.createdAt).getTime() > COACH_RETENTION_DAYS * 86400000;
}

export async function listRallies(): Promise<RallyMeta[]> {
  const list = (await readJson<RallyMeta[]>(RALLY_INDEX)) ?? [];
  const expired = list.filter((m) => rallyExpiredForCoach(m));
  if (expired.length) {
    for (const m of expired) await deleteRally(m.id);
    return list.filter((m) => !rallyExpiredForCoach(m));
  }
  return list;
}

export async function getRally(id: string): Promise<RallyRecord | null> {
  return readJson<RallyRecord>(recKey(id));
}

export async function saveRally(rec: RallyRecord): Promise<void> {
  const bytes = await writeJson(recKey(rec.id), rec);
  const list = (await readJson<RallyMeta[]>(RALLY_INDEX)) ?? [];
  const meta = rallyMetaOf(rec, bytes);
  const i = list.findIndex((m) => m.id === rec.id);
  if (i >= 0) list[i] = meta;
  else list.unshift(meta);
  await writeJson(RALLY_INDEX, list);
}

export async function deleteRally(id: string): Promise<void> {
  const rec = await getRally(id);
  deleteFileUri(rec?.video.localUri);
  await removeKey(recKey(id));
  const list = (await readJson<RallyMeta[]>(RALLY_INDEX)) ?? [];
  await writeJson(
    RALLY_INDEX,
    list.filter((m) => m.id !== id),
  );
}

export async function updateRally(id: string, patch: (r: RallyRecord) => RallyRecord): Promise<RallyRecord | null> {
  const rec = await getRally(id);
  if (!rec) return null;
  const next = patch(rec);
  await saveRally(next);
  return next;
}

export async function addShareToRally(id: string, share: LocalShare): Promise<void> {
  await updateRally(id, (r) => ({ ...r, shares: [...r.shares.filter((s) => s.id !== share.id), share] }));
}
