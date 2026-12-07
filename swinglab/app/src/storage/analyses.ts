/**
 * 端末内の解析（index.json に要約、record-<id>.json に結果と骨格）。
 */
import type { AnalysisResult } from '../analysis/types';
import { expiredForCoach } from '../lib/compare';
import { confidenceTier, effectiveLevel, isPendingVerification } from '../lib/present';
import { deleteFileUri, readJson, removeKey, wipeAnalysesStorage, writeJson } from './kv';
import type { AnalysisMeta, AnalysisRecord, LocalShare, OutboxItem } from './types';

const INDEX = 'index';
const OUTBOX = 'outbox';
const recKey = (id: string) => `record-${id}`;

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function countsOf(result: AnalysisResult): AnalysisMeta['counts'] {
  const c = { alert: 0, caution: 0, ok: 0, unknown: 0, reference: 0 };
  for (const j of [...result.injuryRisks, ...result.efficiency]) {
    const level = effectiveLevel(j);
    if ((level === 'alert' || level === 'caution') && isPendingVerification(j)) c.reference++;
    else c[level]++;
  }
  return c;
}

export function metaOf(rec: AnalysisRecord, bytes?: number): AnalysisMeta {
  return {
    id: rec.id,
    createdAt: rec.createdAt,
    recordedAt: rec.recordedAt,
    subject: rec.subject,
    device: rec.device,
    conditions: rec.conditions,
    counts: countsOf(rec.result),
    confidenceLevel: confidenceTier(rec.result),
    shares: rec.shares,
    hasReply: rec.hasReply,
    bytes: bytes ?? rec.bytes,
  };
}

export async function listAnalyses(): Promise<AnalysisMeta[]> {
  const list = (await readJson<AnalysisMeta[]>(INDEX)) ?? [];
  // コーチの端末の会員の解析は30日で消す
  const expired = list.filter((m) => expiredForCoach(m));
  if (expired.length) {
    for (const m of expired) await deleteAnalysis(m.id);
    return list.filter((m) => !expiredForCoach(m));
  }
  return list;
}

export async function getAnalysis(id: string): Promise<AnalysisRecord | null> {
  return readJson<AnalysisRecord>(recKey(id));
}

export async function saveAnalysis(rec: AnalysisRecord): Promise<void> {
  const bytes = await writeJson(recKey(rec.id), rec);
  const list = (await readJson<AnalysisMeta[]>(INDEX)) ?? [];
  const meta = metaOf(rec, bytes);
  const i = list.findIndex((m) => m.id === rec.id);
  if (i >= 0) list[i] = meta;
  else list.unshift(meta);
  await writeJson(INDEX, list);
}

export async function deleteAnalysis(id: string): Promise<void> {
  const rec = await getAnalysis(id);
  deleteFileUri(rec?.videoUri);
  await removeKey(recKey(id));
  const list = (await readJson<AnalysisMeta[]>(INDEX)) ?? [];
  await writeJson(
    INDEX,
    list.filter((m) => m.id !== id),
  );
}

export async function addShareToRecord(id: string, share: LocalShare): Promise<void> {
  const rec = await getAnalysis(id);
  if (!rec) return;
  rec.shares = [...rec.shares.filter((s) => s.id !== share.id), share];
  await saveAnalysis(rec);
}

export async function deleteAllLocal(): Promise<void> {
  wipeAnalysesStorage();
}

export async function storageSummary(): Promise<{ count: number; bytes: number }> {
  const list = await listAnalyses();
  return { count: list.length, bytes: list.reduce((a, m) => a + (m.bytes ?? 0), 0) };
}

// ───────── 送信待ち ─────────

export async function listOutbox(): Promise<OutboxItem[]> {
  return (await readJson<OutboxItem[]>(OUTBOX)) ?? [];
}
export async function pushOutbox(item: OutboxItem): Promise<void> {
  await writeJson(OUTBOX, [...(await listOutbox()), item]);
}
export async function removeOutbox(id: string): Promise<void> {
  await writeJson(
    OUTBOX,
    (await listOutbox()).filter((o) => o.id !== id),
  );
}
