/**
 * 運動連鎖（キネティックチェーン）: 骨盤 → 体幹 → 上腕 → 前腕 → 手 の角速度ピークの順序と受け渡し。
 * ワールド座標（MediaPipe の 3D 推定）を使う。ワールド座標がなければ unknown。
 *
 * 角速度の定義
 *   骨盤: 両腰の線と鉛直から作る座標系の回転の角速度の大きさ
 *   体幹: 両肩の線と体幹軸（両腰中点→両肩中点）から作る座標系の回転の角速度の大きさ
 *   上腕・前腕・手: 肩→肘、肘→手首、手首→（人差し指と小指の付け根の中点）の向きの変化の速さ
 *   （ベクトルの向きの変化なので、腕の軸まわりのひねり＝内旋・回内は含まれない）
 */
import { LM, sideJoints } from './landmarks';
import { type V3, RAD, argMax, clamp, cross3, isFinite3, len3, mid3, norm3, refinePeak, scale3, sub3, dot3 } from './math';
import { hipMid3, shoulderMid3, wristSpeed } from './signals';
import type { PreparedTrack } from './smoothing';
import type { ChainResult, ChainSegment, ChainSegmentId, Conditions, Phases } from './types';

export const CHAIN_ORDER: ChainSegmentId[] = ['pelvis', 'trunk', 'upper_arm', 'forearm', 'hand'];

const UP: V3 = { x: 0, y: -1, z: 0 }; // MediaPipe のワールド座標は y が下向き

type Frame3 = [V3, V3, V3];

function orthoFrame(lateral: V3, upRef: V3): Frame3 | null {
  const l = norm3(lateral);
  const u0 = sub3(upRef, scale3(l, dot3(upRef, l)));
  const u = norm3(u0);
  if (!isFinite3(l) || !isFinite3(u)) return null;
  return [l, u, cross3(l, u)];
}

/** 座標系の列 R(t) から角速度ベクトル（rad/s）を求める: W = R' Rᵀ（歪対称）の成分 */
export function frameAngularVelocity(frames: (Frame3 | null)[], t: number[]): V3[] {
  const n = frames.length;
  const out: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? i - 1 : i;
    const b = i < n - 1 ? i + 1 : i;
    const Fa = frames[a];
    const Fb = frames[b];
    const F = frames[i];
    const dt = t[b] - t[a];
    if (!Fa || !Fb || !F || !(dt > 0) || a === b) {
      out.push({ x: NaN, y: NaN, z: NaN });
      continue;
    }
    // W[r][c] = Σ_k dE_k[r] * E_k[c]
    const W = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    for (let k = 0; k < 3; k++) {
      const d = scale3(sub3(Fb[k], Fa[k]), 1 / dt);
      const e = F[k];
      const dv = [d.x, d.y, d.z];
      const ev = [e.x, e.y, e.z];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) W[r][c] += dv[r] * ev[c];
    }
    out.push({ x: (W[2][1] - W[1][2]) / 2, y: (W[0][2] - W[2][0]) / 2, z: (W[1][0] - W[0][1]) / 2 });
  }
  return out;
}

/** 単位ベクトルの向きの変化の速さ（deg/s） */
function vectorAngularSpeed(vecs: V3[], t: number[]): number[] {
  const u = vecs.map(norm3);
  const n = u.length;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? i - 1 : i;
    const b = i < n - 1 ? i + 1 : i;
    const dt = t[b] - t[a];
    if (a === b || !(dt > 0) || !isFinite3(u[a]) || !isFinite3(u[b])) {
      out.push(NaN);
      continue;
    }
    out.push((len3(sub3(u[b], u[a])) / dt) * RAD);
  }
  return out;
}

export type ChainComputation = ChainResult & {
  /** 体幹の角速度ベクトル（rad/s） */
  trunkOmega: V3[] | null;
  wristSpeedPeak: number | null;
};

const unknownChain = (reason: ChainResult['reason']): ChainComputation => ({
  status: 'unknown',
  reason,
  segments: CHAIN_ORDER.map((id) => ({ id, peakT: null, peakFrame: null, peakSpeed: null })),
  orderScore: null,
  gapsMs: null,
  gainRatios: null,
  armDominance: null,
  series: null,
  window: null,
  trunkOmega: null,
  wristSpeedPeak: null,
});

export function computeChain(p: PreparedTrack, cond: Conditions, phases: Phases): ChainComputation {
  if (!p.worldAvailable || !p.world) return unknownChain('no_world_landmarks');
  const world = p.world;
  const j = sideJoints(cond.hand);

  const pelvisFrames = world.map((w) => orthoFrame(sub3(w[LM.rightHip], w[LM.leftHip]), UP));
  const trunkFrames = world.map((w) =>
    orthoFrame(sub3(w[LM.rightShoulder], w[LM.leftShoulder]), sub3(shoulderMid3(w), hipMid3(w))),
  );
  const pelvisW = frameAngularVelocity(pelvisFrames, p.t);
  const trunkW = frameAngularVelocity(trunkFrames, p.t);
  const series: Record<ChainSegmentId, number[]> = {
    pelvis: pelvisW.map((w) => len3(w) * RAD),
    trunk: trunkW.map((w) => len3(w) * RAD),
    upper_arm: vectorAngularSpeed(
      world.map((w) => sub3(w[j.elbow], w[j.shoulder])),
      p.t,
    ),
    forearm: vectorAngularSpeed(
      world.map((w) => sub3(w[j.wrist], w[j.elbow])),
      p.t,
    ),
    hand: vectorAngularSpeed(
      world.map((w) => sub3(mid3(w[j.index], w[j.pinky]), w[j.wrist])),
      p.t,
    ),
  };

  const extra = Math.max(1, Math.round(0.1 * p.fps));
  let start = phases.loadingEndFrame;
  const end = Math.min(p.n - 1, phases.impactFrame + extra);
  if (end - start < 3) start = phases.loadingStartFrame;
  if (end - start < 3) return { ...unknownChain('phase_not_found'), series: roundSeries(series) };

  const segments: ChainSegment[] = CHAIN_ORDER.map((id) => {
    const s = series[id];
    const k = argMax(s, start, end);
    if (k < 0) return { id, peakT: null, peakFrame: null, peakSpeed: null };
    const kf = refinePeak(s, k);
    const lo = Math.floor(kf);
    const frac = kf - lo;
    const tPeak = lo + 1 < p.n ? p.t[lo] + frac * (p.t[lo + 1] - p.t[lo]) : p.t[lo];
    return { id, peakT: tPeak, peakFrame: k, peakSpeed: s[k] };
  });

  const valid = segments.filter((s) => s.peakT != null);
  if (valid.length < 3) return { ...unknownChain('missing_landmarks'), series: roundSeries(series) };

  // 順序: すべての組 (i<j) のうち、近位のピークが遠位より後に来ていない割合。同時（半コマ以内）は正しい扱い。
  const tol = 0.5 / p.fps;
  let pairs = 0;
  let good = 0;
  for (let a = 0; a < segments.length; a++) {
    for (let b = a + 1; b < segments.length; b++) {
      const ta = segments[a].peakT;
      const tb = segments[b].peakT;
      if (ta == null || tb == null) continue;
      pairs++;
      if (tb - ta >= -tol) good++;
    }
  }
  const gapsMs: number[] = [];
  const gains: number[] = [];
  for (let k = 0; k + 1 < segments.length; k++) {
    const a = segments[k];
    const b = segments[k + 1];
    if (a.peakT != null && b.peakT != null) gapsMs.push((b.peakT - a.peakT) * 1000);
    else gapsMs.push(NaN);
    if (a.peakSpeed != null && b.peakSpeed != null && a.peakSpeed > 0) gains.push(b.peakSpeed / a.peakSpeed);
    else gains.push(NaN);
  }

  // 腕打ちの度合い: 体幹の回転だけで手首が出せる速さ（|ω_trunk × (手首 − 腰中心)|）の最大値が、
  // 実際の手首速度の最大値に占める割合 c を求め、1 − c とする（1 に近いほど腕だけで振っている）。
  const ws = wristSpeed(p, cond.hand).speed;
  const wristPeak = ws[argMax(ws, start, end)];
  let rigidPeak = 0;
  for (let i = start; i <= end; i++) {
    const w = trunkW[i];
    const r = sub3(world[i][j.wrist], hipMid3(world[i]));
    if (!isFinite3(w) || !isFinite3(r)) continue;
    rigidPeak = Math.max(rigidPeak, len3(cross3(w, r)));
  }
  const armDominance = wristPeak > 0 ? 1 - clamp(rigidPeak / wristPeak, 0, 1) : null;

  return {
    status: 'measured',
    segments,
    orderScore: pairs ? good / pairs : null,
    gapsMs,
    gainRatios: gains,
    armDominance,
    series: roundSeries(series),
    window: { startFrame: start, endFrame: end },
    trunkOmega: trunkW,
    wristSpeedPeak: Number.isFinite(wristPeak) ? wristPeak : null,
  };
}

function roundSeries(s: Record<ChainSegmentId, number[]>): Record<ChainSegmentId, number[]> {
  const out = {} as Record<ChainSegmentId, number[]>;
  for (const k of CHAIN_ORDER) out[k] = s[k].map((v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : NaN));
  return out;
}
