/**
 * S09 運動連鎖のタイミング図・速さの受け渡しのデータ（純粋な関数）。
 */
import type { AnalysisResult, ChainSegmentId, PoseTrack } from '../analysis/types';

export const CHAIN_SEGMENTS: ChainSegmentId[] = ['pelvis', 'trunk', 'upper_arm', 'forearm', 'hand'];
/** ja.ts の segmentLabel のキー */
export const SEGMENT_COPY_KEY: Record<ChainSegmentId, 'pelvis' | 'trunk' | 'upperArm' | 'forearm' | 'hand'> = {
  pelvis: 'pelvis',
  trunk: 'trunk',
  upper_arm: 'upperArm',
  forearm: 'forearm',
  hand: 'hand',
};

/** 順序の図を出すのに必要な fps（product-spec S09【仮置き】 50） */
export const MIN_CHAIN_FPS = 50;

export type ChainRow = {
  id: ChainSegmentId;
  /** 打球を 0 とした秒 */
  points: { x: number; y: number }[];
  peak: { x: number; y: number; frame: number } | null;
  /** 実際にピークが来た順番（1始まり）。ピークがないとき null */
  rank: number | null;
  /** 理想の順番（上からの段の番号）と違う */
  swapped: boolean;
};

export type ChainChartModel = {
  rows: ChainRow[];
  xMin: number;
  xMax: number;
  /** 各段の y を 0〜1 にそろえるための最大値 */
  yMax: number;
  /** 入れ替わった隣の段の組（理想の順番で上の段, 下の段） */
  swaps: [ChainSegmentId, ChainSegmentId][];
};

/**
 * 角速度の山の図。x は打球を 0 とした秒、y は deg/s（段ごとに最大で割る前の値）。
 * fps 不足・測れないときは null（図を出さず案内文にする）。
 */
export function chainChartModel(
  result: Pick<AnalysisResult, 'chain' | 'phases' | 'confidence'>,
  track: Pick<PoseTrack, 'frames'>,
): ChainChartModel | null {
  const { chain, phases } = result;
  if (chain.status !== 'measured' || !chain.series || result.confidence.fps < MIN_CHAIN_FPS) return null;
  const ts = track.frames.map((f) => f.t);
  const impactT = ts[phases.impactFrame] ?? 0;
  const w = chain.window ?? { startFrame: 0, endFrame: ts.length - 1 };
  const start = Math.max(0, w.startFrame);
  const end = Math.min(ts.length - 1, Math.max(w.endFrame, phases.impactFrame + Math.round(0.1 * result.confidence.fps)));

  const ranked = chain.segments
    .filter((s) => s.peakT != null)
    .slice()
    .sort((a, b) => (a.peakT as number) - (b.peakT as number));
  const rankOf = new Map<ChainSegmentId, number>(ranked.map((s, i) => [s.id, i + 1]));

  let yMax = 1;
  const rows: ChainRow[] = CHAIN_SEGMENTS.map((id, idx) => {
    const series = chain.series![id] ?? [];
    const points: { x: number; y: number }[] = [];
    for (let i = start; i <= end && i < series.length; i++) {
      const y = Math.abs(series[i]);
      if (!Number.isFinite(y)) continue;
      points.push({ x: ts[i] - impactT, y });
      if (y > yMax) yMax = y;
    }
    const seg = chain.segments.find((s) => s.id === id);
    const peak =
      seg && seg.peakFrame != null && seg.peakT != null
        ? { x: seg.peakT - impactT, y: Math.abs(seg.peakSpeed ?? 0), frame: seg.peakFrame }
        : null;
    const rank = rankOf.get(id) ?? null;
    return { id, points, peak, rank, swapped: rank != null && rank !== idx + 1 };
  });

  const swaps: [ChainSegmentId, ChainSegmentId][] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const a = rows[i].rank;
    const b = rows[i + 1].rank;
    if (a != null && b != null && a > b) swaps.push([rows[i].id, rows[i + 1].id]);
  }
  const xMin = ts[start] - impactT;
  const xMax = Math.max(ts[end] - impactT, 0.02);
  return { rows, xMin, xMax, yMax, swaps };
}

export type SpeedRow = {
  from: ChainSegmentId;
  to: ChainSegmentId;
  ratio: number | null;
  /** 1.0 未満（遅くなっている）・ほぼ同じ・速くなっている */
  trend: 'faster' | 'same' | 'slower' | null;
  /** 矢印の太さ（px） */
  width: number;
};

export function speedRows(result: Pick<AnalysisResult, 'chain'>, scale = 5): SpeedRow[] {
  const ratios = result.chain.gainRatios ?? [];
  return CHAIN_SEGMENTS.slice(0, -1).map((from, i) => {
    const r = ratios[i];
    const ratio = r != null && Number.isFinite(r) ? r : null;
    const trend = ratio == null ? null : ratio < 0.95 ? 'slower' : ratio <= 1.05 ? 'same' : 'faster';
    return { from, to: CHAIN_SEGMENTS[i + 1], ratio, trend, width: ratio == null ? 0 : Math.max(2, Math.min(12, ratio * scale)) };
  });
}

/** ×1.4 の 1.4（小数1桁） */
export function ratioLabel(r: number): string {
  return r.toFixed(1);
}
