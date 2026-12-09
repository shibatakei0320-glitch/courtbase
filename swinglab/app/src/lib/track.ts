/**
 * PoseTrack の保存・共有用の整形と、骨格の描画に使う関節のつなぎ（純粋な関数）。
 */
import type { AnalysisResult, Hand, KeyFrame, Phases, PoseFrame, PoseTrack } from '../analysis/types';

const roundTo = (x: number, d: number) => {
  const p = 10 ** d;
  return Math.round(x * p) / p;
};

/** 端末に保存する形（座標を丸めるだけ。コマは減らさない＝打球を直したときに同じ結果を再計算できる） */
export function roundTrack(track: PoseTrack, decimals = 4): PoseTrack {
  return {
    fps: track.fps,
    width: track.width,
    height: track.height,
    frames: track.frames.map((f) => roundFrame(f, decimals, true)),
  };
}

function roundFrame(f: PoseFrame, d: number, keepWorld: boolean): PoseFrame {
  const out: PoseFrame = {
    t: roundTo(f.t, 4),
    landmarks: f.landmarks.map((l) => ({
      x: roundTo(l.x, d),
      y: roundTo(l.y, d),
      z: roundTo(l.z, d),
      visibility: roundTo(l.visibility, 2),
    })),
  };
  if (keepWorld && f.world) out.world = f.world.map((w) => ({ x: roundTo(w.x, d), y: roundTo(w.y, d), z: roundTo(w.z, d) }));
  return out;
}

/**
 * 共有用に間引いた PoseTrack（contracts.md 6章 `track`）。
 * 座標は小数3桁、ワールド座標は既定で落とす。コマ数が maxFrames を超えるときは等間隔に間引き、fps を合わせて下げる。
 */
export function thinTrack(
  track: PoseTrack,
  opts: { maxFrames?: number; decimals?: number; keepWorld?: boolean } = {},
): PoseTrack {
  // サーバーの上限は900コマ。結果のコマ番号（keyFrames・phases）をそのまま使えるよう、上限内なら間引かない
  const maxFrames = opts.maxFrames ?? 900;
  const d = opts.decimals ?? 3;
  const step = Math.max(1, Math.ceil(track.frames.length / maxFrames));
  const frames = track.frames.filter((_, i) => i % step === 0).map((f) => roundFrame(f, d, !!opts.keepWorld));
  return { fps: roundTo(track.fps / step, 3), width: track.width, height: track.height, frames };
}

/** 時刻にいちばん近いコマ */
export function frameAtTime(track: Pick<PoseTrack, 'frames'>, t: number): number {
  const fr = track.frames;
  if (!fr.length) return 0;
  let lo = 0;
  let hi = fr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fr[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(fr[lo - 1].t - t) <= Math.abs(fr[lo].t - t)) return lo - 1;
  return lo;
}

/**
 * 結果のコマ番号（phases・keyFrames。元の動画のコマ）を、共有で間引いたトラックのコマ番号に直す（qa D7）。
 * 時刻（startT・endT・t）から frameAtTime で引くので、間引いていないトラックではそのままの番号になる。
 * impactFrame など時刻を持たない番号は、同じ番号の場面・注目コマの時刻を使う（無ければコマ数の比で寄せる）。
 */
export function resultOnTrack(
  result: Pick<AnalysisResult, 'phases' | 'keyFrames'>,
  track: Pick<PoseTrack, 'frames'>,
): { phases: Phases; keyFrames: KeyFrame[] } {
  const { phases } = result;
  const n = track.frames.length;
  const at = (t: number) => frameAtTime(track, t);
  // 元のコマ番号 → 時刻（場面の端と注目コマから集める）
  const timeOf = new Map<number, number>();
  for (const r of phases.ranges) {
    timeOf.set(r.startFrame, r.startT);
    timeOf.set(r.endFrame, r.endT);
  }
  for (const k of result.keyFrames) timeOf.set(k.frame, k.t);
  const origCount = phases.wristSpeed?.length ?? 0;
  const map = (f: number) => {
    const t = timeOf.get(f);
    if (t != null && Number.isFinite(t)) return at(t);
    if (origCount > 1 && n > 1) return Math.min(n - 1, Math.max(0, Math.round((f * (n - 1)) / (origCount - 1))));
    return Math.min(Math.max(0, n - 1), Math.max(0, f));
  };
  return {
    phases: {
      ...phases,
      ranges: phases.ranges.map((r) => ({ ...r, startFrame: at(r.startT), endFrame: at(r.endT) })),
      impactFrame: map(phases.impactFrame),
      loadingStartFrame: map(phases.loadingStartFrame),
      loadingEndFrame: map(phases.loadingEndFrame),
    },
    keyFrames: result.keyFrames.map((k) => ({ ...k, frame: at(k.t) })),
  };
}

// ───────── 骨格のつなぎ ─────────

/** 体の線（MediaPipe の番号）。顔は鼻だけ（頭の丸で描く） */
export const BODY_EDGES: [number, number][] = [
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [27, 31],
  [24, 26],
  [26, 28],
  [28, 32],
];
const LEFT_ARM: [number, number][] = [
  [11, 13],
  [13, 15],
];
const RIGHT_ARM: [number, number][] = [
  [12, 14],
  [14, 16],
];

/** 利き腕（肩→肘→手首）は黄色で描く。左右は本人から見た左右（MediaPipe と同じ） */
export function skeletonEdges(hand: Hand): { body: [number, number][]; leadArm: [number, number][] } {
  return hand === 'right'
    ? { body: [...BODY_EDGES, ...LEFT_ARM], leadArm: RIGHT_ARM }
    : { body: [...BODY_EDGES, ...RIGHT_ARM], leadArm: LEFT_ARM };
}

export const SKELETON_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/** 可視度がこれ未満の関節は「推定できていない」として点線・薄く描く */
export const LOW_VISIBILITY = 0.5;

export function frameIsMissing(f: PoseFrame | undefined): boolean {
  return !f || f.landmarks.length === 0;
}
