/**
 * 姿勢推定の骨格（最大2人、順番は不定）を「手前の人」「奥の人」に分け、足元・手首・体の大きさを取り出す。
 */
import { applyH } from './geometry';
import type { CourtFit, PersonPose, Pt, RallyFrame, Side } from './types';

export const LM = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lElbow: 13,
  rElbow: 14,
  lWrist: 15,
  rWrist: 16,
  lHip: 23,
  rHip: 24,
  lAnkle: 27,
  rAnkle: 28,
} as const;

const VIS = 0.3;

function px(p: { x: number; y: number }, W: number, H: number): Pt {
  return { x: p.x * W, y: p.y * H };
}

export function visible(pose: PersonPose, i: number): boolean {
  const p = pose[i];
  return !!p && (p.visibility == null || p.visibility >= VIS) && Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** 外接矩形（解析フレームの px） */
export function poseBox(pose: PersonPose, W: number, H: number): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  pose.forEach((p, i) => {
    if (!visible(pose, i)) return;
    x0 = Math.min(x0, p.x * W);
    y0 = Math.min(y0, p.y * H);
    x1 = Math.max(x1, p.x * W);
    y1 = Math.max(y1, p.y * H);
  });
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** 足元の画像座標：両足首の中点。足首が見えなければ人の枠の下端の中央 */
export function feetImage(pose: PersonPose, W: number, H: number, useBoxBottom = false): Pt | null {
  if (!useBoxBottom && visible(pose, LM.lAnkle) && visible(pose, LM.rAnkle)) {
    const a = px(pose[LM.lAnkle], W, H);
    const b = px(pose[LM.rAnkle], W, H);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  const box = poseBox(pose, W, H);
  return box ? { x: (box.x0 + box.x1) / 2, y: box.y1 } : null;
}

/** 体の大きさ：両肩の中点〜両足首の中点の長さ（px） */
export function bodySize(pose: PersonPose, W: number, H: number): number | null {
  const sh = mid(pose, LM.lShoulder, LM.rShoulder, W, H);
  const an = mid(pose, LM.lAnkle, LM.rAnkle, W, H);
  if (sh && an) return Math.hypot(sh.x - an.x, sh.y - an.y);
  const box = poseBox(pose, W, H);
  return box ? (box.y1 - box.y0) * 0.8 : null;
}

export function mid(pose: PersonPose, i: number, j: number, W: number, H: number): Pt | null {
  if (!visible(pose, i) || !visible(pose, j)) return null;
  const a = px(pose[i], W, H);
  const b = px(pose[j], W, H);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function point(pose: PersonPose, i: number, W: number, H: number): Pt | null {
  return visible(pose, i) ? px(pose[i], W, H) : null;
}

export type SidedPoses = {
  near: PersonPose | null;
  far: PersonPose | null;
  /**
   * ball を渡したとき：その側に 2 人以上いて、どちらが打ったか決められない（ダブルス。球から 2 人までの距離が近い）。
   * このときの near / far は球に近い方だが、種類の判定などには使わない
   */
  ambiguous?: { near: boolean; far: boolean };
};

/** 球（画像 px）から人の枠までの距離（枠の中なら 0）を、その人の大きさ（枠の高さ）で割ったもの */
function boxDistRatio(pose: PersonPose, ball: Pt, W: number, H: number): number {
  const b = poseBox(pose, W, H);
  if (!b) return Infinity;
  const dx = Math.max(0, b.x0 - ball.x, ball.x - b.x1);
  const dy = Math.max(0, b.y0 - ball.y, ball.y - b.y1);
  return Math.hypot(dx, dy) / Math.max(4, b.y1 - b.y0);
}

/**
 * 骨格を手前・奥に分ける。コートがあれば足元のコート座標（y < 0 が手前）、なければ足元が画面の下にある方が手前。
 */
export function assignSides(poses: PersonPose[] | undefined, W: number, H: number, court: CourtFit | null, ball?: Pt): SidedPoses {
  const out: SidedPoses = { near: null, far: null };
  if (!poses || !poses.length) return out;
  const items = poses
    .map((p) => {
      const f = feetImage(p, W, H);
      const g = f && court ? applyH(court.Hinv, f) : null;
      return { p, f, g };
    })
    .filter((q) => q.f);
  if (court) {
    const bySide: Record<Side, typeof items> = { near: [], far: [] };
    for (const q of items) bySide[q.g!.y < 0 ? 'near' : 'far'].push(q);
    for (const side of ['near', 'far'] as Side[]) {
      const list = bySide[side];
      if (!list.length) continue;
      if (list.length === 1) {
        out[side] = list[0].p;
        continue;
      }
      if (ball) {
        // ダブルス：球に近い人を打った人とする。2 人とも同じくらい近い（遠い）なら決められない
        const d = list.map((q) => ({ p: q.p, d: boxDistRatio(q.p, ball, W, H) })).sort((a, b) => a.d - b.d);
        out[side] = d[0].p;
        const clear = d[0].d <= 0.6 && d[1].d >= d[0].d + 0.5;
        (out.ambiguous ??= { near: false, far: false })[side] = !clear;
        continue;
      }
      // 球が分からなければ、ネットから遠い方（ベースライン側）をその側の人とする
      list.sort((a, b) => Math.abs(b.g!.y) - Math.abs(a.g!.y));
      out[side] = list[0].p;
    }
    return out;
  }
  items.sort((a, b) => b.f!.y - a.f!.y);
  out.near = items[0]?.p ?? null;
  out.far = items[1]?.p ?? null;
  return out;
}

/** 時刻 t に一番近い、骨格のあるフレーム（maxDt 秒以内） */
export function nearestPoseFrame(frames: RallyFrame[], t: number, maxDt: number): RallyFrame | null {
  let best: RallyFrame | null = null;
  let bd = Infinity;
  // frames は時刻順。二分探索で近くだけ見る
  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (frames[m].t <= t) lo = m;
    else hi = m;
  }
  for (let k = Math.max(0, lo - 8); k <= Math.min(frames.length - 1, hi + 8); k++) {
    const f = frames[k];
    if (!f.poses) continue;
    const d = Math.abs(f.t - t);
    if (d < bd) {
      bd = d;
      best = f;
    }
  }
  return best && bd <= maxDt ? best : null;
}

/** 時刻 t の前後 maxDt 秒の、骨格のあるフレームすべて */
export function poseFramesAround(frames: RallyFrame[], t: number, maxDt: number): RallyFrame[] {
  return frames.filter((f) => f.poses && Math.abs(f.t - t) <= maxDt + 1e-9);
}
