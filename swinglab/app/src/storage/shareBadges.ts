/**
 * 共有の札の件数を、中身（result）から数え直したものを端末に覚えておく（qa D12）。
 * サーバーの一覧は件数しか返さないため、一度開いた共有はこちらの件数で札を出す（古いエンジンで送った共有の「注意」を「参考」に直す）。
 */
import type { BadgeCounts } from '@/lib/present';

import { readJson, writeJson } from './kv';

const KEY = 'share-badges';
/** 覚えておく件数の上限（古いものから捨てる） */
const MAX = 300;

export type BadgeMap = Record<string, BadgeCounts>;

export async function readShareBadges(): Promise<BadgeMap> {
  return (await readJson<BadgeMap>(KEY)) ?? {};
}

export async function rememberShareBadges(id: string, counts: BadgeCounts | null): Promise<void> {
  const map = await readShareBadges();
  const cur = map[id];
  if (counts && cur && cur.alert === counts.alert && cur.caution === counts.caution && cur.reference === counts.reference) return;
  delete map[id];
  if (counts) map[id] = counts;
  const ids = Object.keys(map);
  for (const old of ids.slice(0, Math.max(0, ids.length - MAX))) delete map[old];
  await writeJson(KEY, map);
}
