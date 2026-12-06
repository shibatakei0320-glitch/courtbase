/**
 * 前処理済みトラックから、よく使う時系列（関節角・速度など）を作る。
 */
import { LM, sideJoints } from './landmarks';
import {
  type V2,
  type V3,
  isFinite2,
  isFinite3,
  jointAngle2,
  jointAngle3,
  len2,
  len3,
  median,
  mid2,
  mid3,
  sub2,
  sub3,
} from './math';
import { derivative, type PreparedTrack } from './smoothing';
import type { Hand, View } from './types';

export const hipMid2 = (p: PreparedTrack, i: number): V2 => mid2(p.img[i][LM.leftHip], p.img[i][LM.rightHip]);
export const shoulderMid2 = (p: PreparedTrack, i: number): V2 =>
  mid2(p.img[i][LM.leftShoulder], p.img[i][LM.rightShoulder]);
export const hipMid3 = (w: V3[]): V3 => mid3(w[LM.leftHip], w[LM.rightHip]);
export const shoulderMid3 = (w: V3[]): V3 => mid3(w[LM.leftShoulder], w[LM.rightShoulder]);

/** 体幹長（画素、両腰中点〜両肩中点）の中央値。2D の長さの正規化に使う。 */
export function trunkLength2D(p: PreparedTrack): number {
  const v: number[] = [];
  for (let i = 0; i < p.n; i++) {
    const a = hipMid2(p, i);
    const b = shoulderMid2(p, i);
    if (isFinite2(a) && isFinite2(b)) v.push(len2(sub2(b, a)));
  }
  return median(v);
}

/** 膝の屈曲（180° − 膝角度）の時系列 */
export function kneeFlexion(p: PreparedTrack, side: Hand, source: '2d' | 'world'): number[] {
  const j = sideJoints(side);
  const out: number[] = [];
  for (let i = 0; i < p.n; i++) {
    if (source === 'world') {
      const w = p.world?.[i];
      if (w && isFinite3(w[j.hip]) && isFinite3(w[j.knee]) && isFinite3(w[j.ankle])) {
        out.push(180 - jointAngle3(w[j.hip], w[j.knee], w[j.ankle]));
      } else out.push(NaN);
    } else {
      const g = p.img[i];
      if (isFinite2(g[j.hip]) && isFinite2(g[j.knee]) && isFinite2(g[j.ankle])) {
        out.push(180 - jointAngle2(g[j.hip], g[j.knee], g[j.ankle]));
      } else out.push(NaN);
    }
  }
  return out;
}

/** 膝の角度をどの座標で測るか: 真横は 2D、それ以外はワールド座標（なければ測れない） */
export function kneeSource(p: PreparedTrack, view: View): '2d' | 'world' | null {
  if (view === 'side') return '2d';
  return p.worldAvailable ? 'world' : null;
}

/** 利き手の手首速度。ワールド座標があれば m/s（腰中心からの相対）、なければ 体幹長/s（画像） */
export function wristSpeed(p: PreparedTrack, hand: Hand): { speed: number[]; unit: 'm/s' | 'trunk/s' } {
  const j = sideJoints(hand);
  if (p.worldAvailable && p.world) {
    const xs = p.world.map((w) => w[j.wrist].x);
    const ys = p.world.map((w) => w[j.wrist].y);
    const zs = p.world.map((w) => w[j.wrist].z);
    const dx = derivative(xs, p.t);
    const dy = derivative(ys, p.t);
    const dz = derivative(zs, p.t);
    return { speed: dx.map((_, i) => Math.hypot(dx[i], dy[i], dz[i])), unit: 'm/s' };
  }
  const L = trunkLength2D(p) || 1;
  const xs = p.img.map((g) => g[j.wrist].x / L);
  const ys = p.img.map((g) => g[j.wrist].y / L);
  const dx = derivative(xs, p.t);
  const dy = derivative(ys, p.t);
  return { speed: dx.map((_, i) => Math.hypot(dx[i], dy[i])), unit: 'trunk/s' };
}

/** 2D の手首速度ベクトル（画素/s） */
export function wristVelocity2D(p: PreparedTrack, hand: Hand, i: number): V2 {
  const j = sideJoints(hand);
  const a = Math.max(0, i - 1);
  const b = Math.min(p.n - 1, i + 1);
  const dt = p.t[b] - p.t[a];
  if (!(dt > 0)) return { x: NaN, y: NaN };
  const pa = p.img[a][j.wrist];
  const pb = p.img[b][j.wrist];
  return { x: (pb.x - pa.x) / dt, y: (pb.y - pa.y) / dt };
}

export function wristVelocity3D(p: PreparedTrack, hand: Hand, i: number): V3 {
  const j = sideJoints(hand);
  const a = Math.max(0, i - 1);
  const b = Math.min(p.n - 1, i + 1);
  const dt = p.t[b] - p.t[a];
  if (!p.world || !(dt > 0)) return { x: NaN, y: NaN, z: NaN };
  const pa = p.world[a][j.wrist];
  const pb = p.world[b][j.wrist];
  return { x: (pb.x - pa.x) / dt, y: (pb.y - pa.y) / dt, z: (pb.z - pa.z) / dt };
}

/** 区間内の主要関節の可視度の平均と、欠損（補間でも埋まらない）の割合 */
export function jointQuality(p: PreparedTrack, joints: number[], start: number, end: number) {
  let visSum = 0;
  let count = 0;
  let missing = 0;
  for (let i = Math.max(0, start); i <= Math.min(p.n - 1, end); i++) {
    for (const j of joints) {
      visSum += p.vis[i][j];
      count++;
      if (p.missing[i][j]) missing++;
    }
  }
  return { visibility: count ? visSum / count : 0, missingRate: count ? missing / count : 1 };
}

/** 前腕の長さ（2D: 画素の90パーセンタイル＝カメラに平行なときの長さに近い / 3D: 中央値） */
export function forearmLength(p: PreparedTrack, hand: Hand, source: '2d' | 'world'): number {
  const j = sideJoints(hand);
  const v: number[] = [];
  for (let i = 0; i < p.n; i++) {
    if (source === 'world') {
      const w = p.world?.[i];
      if (w && isFinite3(w[j.elbow]) && isFinite3(w[j.wrist])) v.push(len3(sub3(w[j.wrist], w[j.elbow])));
    } else {
      const g = p.img[i];
      if (isFinite2(g[j.elbow]) && isFinite2(g[j.wrist])) v.push(len2(sub2(g[j.wrist], g[j.elbow])));
    }
  }
  if (!v.length) return NaN;
  if (source === 'world') return median(v);
  v.sort((a, b) => a - b);
  return v[Math.floor(0.9 * (v.length - 1))];
}
