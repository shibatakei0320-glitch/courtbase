/**
 * S10 スライダーの注目場面マーカーの並べ方（重ならないよう最小 24px 離し、詰まるときは件数をまとめる）。
 */
import type { AnalysisResult, Level } from '../analysis/types';

export type Marker = { frame: number; t: number; level: Level; ruleIds: string[] };
export type MarkerCluster = { x: number; frames: number[]; level: Level; count: number; ruleIds: string[] };

/** 注目場面 = 注意・要確認の判定が出たコマ */
export function attentionMarkers(result: Pick<AnalysisResult, 'keyFrames'>): Marker[] {
  return result.keyFrames
    .filter((k) => k.level === 'alert' || k.level === 'caution')
    .map((k) => ({ frame: k.frame, t: k.t, level: k.level, ruleIds: k.ruleIds }));
}

/** x 位置（px）でまとめる。minGap 未満で隣り合うものは1つの塊にする */
export function clusterMarkers(markers: Marker[], xOf: (frame: number) => number, minGap = 24): MarkerCluster[] {
  const sorted = markers.slice().sort((a, b) => a.frame - b.frame);
  const out: MarkerCluster[] = [];
  for (const m of sorted) {
    const x = xOf(m.frame);
    const last = out[out.length - 1];
    if (last && x - last.x < minGap) {
      last.frames.push(m.frame);
      last.count++;
      last.ruleIds.push(...m.ruleIds);
      if (m.level === 'alert') last.level = 'alert';
      continue;
    }
    out.push({ x, frames: [m.frame], level: m.level, count: 1, ruleIds: [...m.ruleIds] });
  }
  return out;
}

/** 前後の注目場面へ */
export function neighborMarker(markers: Marker[], frame: number, dir: 1 | -1): number | null {
  const frames = [...new Set(markers.map((m) => m.frame))].sort((a, b) => a - b);
  if (dir > 0) return frames.find((f) => f > frame) ?? null;
  for (let i = frames.length - 1; i >= 0; i--) if (frames[i] < frame) return frames[i];
  return null;
}
