/**
 * ラリーの解析の後半（RN 側、端末内）：WebView のフレーム → analyzeRally → 結果の判定 → 端末に保存。
 * S22（自動）と S23（四隅タップの後の続き）で同じものを使う。
 */
import { analyzeRally, makeRallyConfig, type RallyEngineResult } from '@/rally';
import { coreOf, rallyOutcome, type RallyOutcome } from '@/lib/rallyView';
import type { Role } from '@/lib/permissions';
import { saveRally, type RallyRecord } from '@/storage/rally';

import type { RallyRun } from './rallyRun';

export function computeRally(run: RallyRun): { result: RallyEngineResult; outcome: RallyOutcome } {
  if (!run.frames) throw new Error('no frames');
  const result = analyzeRally(run.frames, {
    config: makeRallyConfig({ hand: run.draft.hand }),
    ...(run.manualCorners ? { manualCorners: run.manualCorners } : {}),
  });
  return { result, outcome: rallyOutcome(result, run.frames.duration) };
}

/** コートが見つからず、人が大きく映っている（スイング解析向けの動画かもしれない） */
export function looksLikeSwing(run: RallyRun): boolean {
  const heights: number[] = [];
  for (const f of run.frames?.frames ?? []) {
    for (const p of f.poses ?? []) {
      const ys = p.filter((l) => l.visibility > 0.5).map((l) => l.y);
      if (ys.length > 8) heights.push(Math.max(...ys) - Math.min(...ys));
    }
  }
  if (heights.length < 5) return false;
  heights.sort((a, b) => a - b);
  return heights[Math.floor(heights.length / 2)] > 0.45;
}

export async function saveRallyResult(run: RallyRun, result: RallyEngineResult, role: Role): Promise<RallyRecord> {
  const now = new Date().toISOString();
  const d = run.draft;
  const rec: RallyRecord = {
    id: run.id,
    kind: 'rally',
    createdAt: now,
    recordedAt: now,
    subject: d.subject,
    device: role === 'staff' ? 'coach' : role === 'guest' ? 'guest' : 'member',
    hand: d.hand,
    courtSource: run.manualCorners ? 'manual' : (result.court.result.fit?.source ?? 'auto'),
    shares: [],
    ...coreOf(result),
    video: {
      localUri: run.clipUri,
      fps: run.frames?.fps ?? result.fps,
      width: run.frames?.videoWidth ?? d.width,
      height: run.frames?.videoHeight ?? d.height,
      duration: d.duration,
      range: d.range,
    },
    stillCandidates: [],
    linkedSwingAnalyses: [],
  };
  if (run.manualCorners) rec.court = { ...rec.court, source: 'manual' };
  await saveRally(rec);
  return rec;
}
