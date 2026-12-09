/**
 * 指標カタログ（contracts.md 3章）＋ rules.json で提案された指標の計算。
 *
 * 2D（画像の角度）とワールド座標（MediaPipe の 3D 推定）の使い分け:
 *   - 画像の面に乗る動き（真横から見た膝・体幹の前後、真後ろ／正面から見た体幹の左右傾き・肩の外転）は 2D。
 *   - 撮影方向によって奥行きに隠れる量（真横からの肩外転、骨盤と肩の回転差、運動連鎖の角速度）はワールド座標。
 *   - どちらでも測れないときは unknown（reason つき）。
 */
import { KEY_JOINTS, LM, frontLegSide, sideJoints } from './landmarks';
import {
  type V2,
  RAD,
  angle2,
  angle3,
  argMax,
  argMin,
  clamp,
  cross3,
  cross2,
  dot2,
  dot3,
  isFinite2,
  isFinite3,
  len2,
  len3,
  median,
  mid2,
  norm2,
  norm3,
  scale2,
  sub2,
  sub3,
  wrapDeg,
} from './math';
import type { ChainComputation } from './kinematics';
import {
  forearmLength,
  hipMid2,
  jointQuality,
  kneeFlexion,
  kneeSource,
  shoulderMid2,
  trunkLength2D,
  wristVelocity2D,
  wristVelocity3D,
} from './signals';
import type { PreparedTrack } from './smoothing';
import type { Conditions, MetricId, MetricSource, MetricUnit, MetricValue, Phases, UnknownReason } from './types';

export const METRIC_UNITS: Record<MetricId, MetricUnit> = {
  front_knee_flexion_max: 'deg',
  knee_extension_range: 'deg',
  trunk_lateral_tilt_max: 'deg',
  trunk_extension_max: 'deg',
  shoulder_abduction_at_impact: 'deg',
  elbow_below_shoulder_at_trophy: 'ratio',
  elbow_flexion_at_impact: 'deg',
  wrist_lead_at_impact: 'ratio',
  hip_shoulder_separation_max: 'deg',
  sequence_order_score: 'score',
  sequence_gap_ms: 'ms',
  speed_gain_ratio: 'ratio',
  arm_dominance_index: 'score',
  pose_confidence: 'score',
  wrist_flexion_at_impact: 'deg',
  trunk_peak_to_impact_ms: 'ms',
  trunk_extension_world_max: 'deg',
  trunk_lateral_tilt_world_max: 'deg',
};

/** 値の出どころによる信頼度の係数 */
const SOURCE_FACTOR = { preferred2d: 1, world: 0.9, worldFallback: 0.8 } as const;

function roundValue(v: number, unit: MetricUnit): number {
  const d = unit === 'deg' || unit === 'ms' ? 1 : 3;
  const m = 10 ** d;
  return Math.round(v * m) / m;
}

type Ctx = {
  p: PreparedTrack;
  cond: Conditions;
  phases: Phases;
  chain: ChainComputation;
  /** 解析区間（loading の始まり〜打球の少し後） */
  winStart: number;
  winEnd: number;
  poseConfidence: number;
  fpsFactor: number;
};

function unknown(id: MetricId, reason: UnknownReason, details?: MetricValue['details']): MetricValue {
  return { id, unit: METRIC_UNITS[id], value: null, status: 'unknown', reason, confidence: 0, details };
}

function measured(
  ctx: Ctx,
  id: MetricId,
  value: number | number[],
  opts: { source: MetricSource; frame?: number; joints: number[]; factor: number; details?: MetricValue['details'] },
): MetricValue {
  const unit = METRIC_UNITS[id];
  const ok = Array.isArray(value) ? value.length > 0 && value.every(Number.isFinite) : Number.isFinite(value);
  if (!ok) return unknown(id, 'missing_landmarks');
  const f = opts.frame;
  const qStart = f != null ? Math.max(0, f - 2) : ctx.winStart;
  const qEnd = f != null ? Math.min(ctx.p.n - 1, f + 2) : ctx.winEnd;
  const q = jointQuality(ctx.p, opts.joints, qStart, qEnd);
  const confidence = clamp(q.visibility * (1 - q.missingRate) * opts.factor, 0, 1);
  return {
    id,
    unit,
    value: Array.isArray(value) ? value.map((v) => roundValue(v, unit)) : roundValue(value, unit),
    status: 'measured',
    source: opts.source,
    frame: f,
    t: f != null ? ctx.p.t[f] : undefined,
    confidence: Math.round(confidence * 1000) / 1000,
    details: opts.details,
  };
}

/** 打球など「ある時点」の値は前後1コマの中央値にする */
function at3(fn: (i: number) => number, i: number, n: number): number {
  const v = [i - 1, i, i + 1].filter((k) => k >= 0 && k < n).map(fn);
  return Number.isFinite(fn(i)) ? median(v) : NaN;
}

const yaw = (x: number, z: number) => Math.atan2(z, x) * RAD;

export function computePoseConfidence(p: PreparedTrack, start: number, end: number) {
  const q = jointQuality(p, KEY_JOINTS, start, end);
  let det = 0;
  let total = 0;
  for (let i = Math.max(0, start); i <= Math.min(p.n - 1, end); i++) {
    total++;
    if (p.detected[i]) det++;
  }
  const missingFrames = total ? 1 - det / total : 1;
  const score = clamp(q.visibility * (1 - q.missingRate), 0, 1);
  return { score, meanVisibility: q.visibility, missingRate: Math.max(q.missingRate, missingFrames) };
}

export function computeMetrics(
  p: PreparedTrack,
  cond: Conditions,
  phases: Phases,
  chain: ChainComputation,
): Record<MetricId, MetricValue> {
  const imp = phases.impactFrame;
  const winStart = phases.loadingStartFrame;
  const winEnd = Math.min(p.n - 1, imp + Math.max(1, Math.round(0.1 * p.fps)));
  const pc = computePoseConfidence(p, winStart, winEnd);
  const fpsFactor = p.fps >= 59 ? 1 : p.fps >= 29 ? 0.85 : 0.6;
  const ctx: Ctx = { p, cond, phases, chain, winStart, winEnd, poseConfidence: pc.score, fpsFactor };

  const dom = sideJoints(cond.hand);
  const front = sideJoints(frontLegSide(cond.stroke, cond.hand));
  const { view } = cond;
  const out = {} as Record<MetricId, MetricValue>;
  const L2 = trunkLength2D(p);

  // ---- 膝 ----
  const kSrc = kneeSource(p, view);
  if (!kSrc) {
    out.front_knee_flexion_max = unknown('front_knee_flexion_max', 'no_world_landmarks');
    out.knee_extension_range = unknown('knee_extension_range', 'no_world_landmarks');
  } else {
    const flex = kneeFlexion(p, frontLegSide(cond.stroke, cond.hand), kSrc);
    const factor = kSrc === '2d' ? SOURCE_FACTOR.preferred2d : SOURCE_FACTOR.worldFallback;
    const legJoints = [front.hip, front.knee, front.ankle];
    const k = argMax(flex, 0, imp);
    if (k < 0) {
      out.front_knee_flexion_max = unknown('front_knee_flexion_max', 'missing_landmarks');
      out.knee_extension_range = unknown('knee_extension_range', 'missing_landmarks');
    } else {
      out.front_knee_flexion_max = measured(ctx, 'front_knee_flexion_max', flex[k], {
        source: kSrc,
        frame: k,
        joints: legJoints,
        factor,
      });
      const m = argMin(flex, k, imp);
      out.knee_extension_range = measured(ctx, 'knee_extension_range', m >= 0 ? flex[k] - flex[m] : NaN, {
        source: kSrc,
        frame: k,
        joints: legJoints,
        factor,
        details: { extendedFrame: m, flexionAtImpact: Number.isFinite(flex[imp]) ? Math.round(flex[imp] * 10) / 10 : null },
      });
    }
  }

  // ---- 体幹 ----
  const trunk2D = (i: number): V2 => sub2(shoulderMid2(p, i), hipMid2(p, i));
  const trunkJoints = [LM.leftShoulder, LM.rightShoulder, LM.leftHip, LM.rightHip];

  // 体幹の左右傾き（画像の面）: 真後ろ・正面のみ
  if (view === 'side') {
    out.trunk_lateral_tilt_max = unknown('trunk_lateral_tilt_max', 'view_not_supported');
  } else {
    const tilt = Array.from({ length: p.n }, (_, i) => {
      const s = trunk2D(i);
      return isFinite2(s) ? Math.atan2(Math.abs(s.x), -s.y) * RAD : NaN;
    });
    const k = argMax(tilt, winStart, imp);
    out.trunk_lateral_tilt_max = measured(ctx, 'trunk_lateral_tilt_max', k >= 0 ? tilt[k] : NaN, {
      source: '2d',
      frame: k >= 0 ? k : undefined,
      joints: trunkJoints,
      factor: SOURCE_FACTOR.preferred2d,
      details: bodyRelativeTrunk(p, winStart, imp),
    });
  }

  // 体幹の後方への反り（画像の面）: 真横のみ。打球方向と反対へ肩が腰より後ろに倒れた角度。
  if (view !== 'side') {
    out.trunk_extension_max = unknown('trunk_extension_max', 'view_not_supported');
  } else {
    const hx = hittingDirectionX(p, cond, phases);
    const lean = Array.from({ length: p.n }, (_, i) => {
      const s = trunk2D(i);
      return isFinite2(s) && hx !== 0 ? Math.atan2(-s.x * hx, -s.y) * RAD : NaN;
    });
    const k = argMax(lean, winStart, imp);
    out.trunk_extension_max = measured(ctx, 'trunk_extension_max', k >= 0 ? lean[k] : NaN, {
      source: '2d',
      frame: k >= 0 ? k : undefined,
      joints: trunkJoints,
      factor: hx !== 0 ? SOURCE_FACTOR.preferred2d : 0,
      details: { hittingDirectionX: hx },
    });
  }

  // ---- 体幹（ワールド座標・体の向き基準。研究部の提案指標。撮影方向によらない） ----
  {
    const wt = worldTrunkAngles(p, winStart, imp);
    if (!wt) {
      out.trunk_extension_world_max = unknown('trunk_extension_world_max', 'no_world_landmarks');
      out.trunk_lateral_tilt_world_max = unknown('trunk_lateral_tilt_world_max', 'no_world_landmarks');
    } else {
      const r1 = (v: number) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
      const ke = argMax(wt.ext, winStart, imp);
      out.trunk_extension_world_max =
        ke < 0
          ? unknown('trunk_extension_world_max', 'missing_landmarks')
          : measured(ctx, 'trunk_extension_world_max', wt.ext[ke], {
              source: 'world',
              frame: ke,
              joints: trunkJoints,
              factor: SOURCE_FACTOR.world,
              details: { atTrophy: r1(wt.ext[phases.loadingEndFrame]), atImpact: r1(wt.ext[imp]) },
            });
      const absLat = wt.lat.map((v) => Math.abs(v));
      const kl = argMax(absLat, winStart, imp);
      // 右肩の側へ傾けば正 → 右利きなら利き手側
      const domSign = cond.hand === 'right' ? 1 : -1;
      out.trunk_lateral_tilt_world_max =
        kl < 0
          ? unknown('trunk_lateral_tilt_world_max', 'missing_landmarks')
          : measured(ctx, 'trunk_lateral_tilt_world_max', absLat[kl], {
              source: 'world',
              frame: kl,
              joints: trunkJoints,
              factor: SOURCE_FACTOR.world,
              details: {
                side: Math.sign(wt.lat[kl]) === domSign ? 'dominant' : Math.sign(wt.lat[kl]) === 0 ? 'none' : 'non_dominant',
                signed: r1(wt.lat[kl]),
              },
            });
    }
  }

  // ---- 肩 ----
  const armJoints = [dom.shoulder, dom.elbow, dom.wrist, dom.hip];
  if (view === 'side') {
    if (p.worldAvailable && p.world) {
      const w = p.world;
      const v = at3((i) => angle3(sub3(w[i][dom.elbow], w[i][dom.shoulder]), sub3(w[i][dom.hip], w[i][dom.shoulder])), imp, p.n);
      out.shoulder_abduction_at_impact = measured(ctx, 'shoulder_abduction_at_impact', v, {
        source: 'world',
        frame: imp,
        joints: armJoints,
        factor: SOURCE_FACTOR.worldFallback,
      });
    } else {
      out.shoulder_abduction_at_impact = unknown('shoulder_abduction_at_impact', 'view_not_supported');
    }
  } else {
    const g = p.img;
    const v = at3((i) => angle2(sub2(g[i][dom.elbow], g[i][dom.shoulder]), sub2(g[i][dom.hip], g[i][dom.shoulder])), imp, p.n);
    out.shoulder_abduction_at_impact = measured(ctx, 'shoulder_abduction_at_impact', v, {
      source: '2d',
      frame: imp,
      joints: armJoints,
      factor: SOURCE_FACTOR.preferred2d,
    });
  }

  // トロフィー時に肘が肩より下がっている量（体幹軸の方向で測る、体幹長比、正＝下）
  {
    const k = phases.loadingEndFrame;
    const g = p.img[k];
    const s = trunk2D(k);
    const u = norm2(s);
    const v = isFinite2(u) && L2 > 0 ? -dot2(sub2(g[dom.elbow], g[dom.shoulder]), u) / L2 : NaN;
    out.elbow_below_shoulder_at_trophy = measured(ctx, 'elbow_below_shoulder_at_trophy', v, {
      source: '2d',
      frame: k,
      joints: [dom.shoulder, dom.elbow, ...trunkJoints],
      factor: SOURCE_FACTOR.preferred2d,
    });
  }

  // ---- 肘 ----
  if (p.worldAvailable && p.world) {
    const w = p.world;
    const v = at3((i) => 180 - angle3(sub3(w[i][dom.shoulder], w[i][dom.elbow]), sub3(w[i][dom.wrist], w[i][dom.elbow])), imp, p.n);
    out.elbow_flexion_at_impact = measured(ctx, 'elbow_flexion_at_impact', v, {
      source: 'world',
      frame: imp,
      joints: [dom.shoulder, dom.elbow, dom.wrist],
      factor: view === 'side' ? SOURCE_FACTOR.world : SOURCE_FACTOR.worldFallback,
    });
  } else if (view === 'side') {
    const g = p.img;
    const v = at3((i) => 180 - angle2(sub2(g[i][dom.shoulder], g[i][dom.elbow]), sub2(g[i][dom.wrist], g[i][dom.elbow])), imp, p.n);
    out.elbow_flexion_at_impact = measured(ctx, 'elbow_flexion_at_impact', v, {
      source: '2d',
      frame: imp,
      joints: [dom.shoulder, dom.elbow, dom.wrist],
      factor: SOURCE_FACTOR.worldFallback,
    });
  } else {
    out.elbow_flexion_at_impact = unknown('elbow_flexion_at_impact', 'no_world_landmarks');
  }

  // 打球時に肘が手首より先行している量（スイング方向に沿って、前腕長比、正＝肘先行）
  if (view === 'side') {
    const dir = norm2(wristVelocity2D(p, cond.hand, imp));
    const fl = forearmLength(p, cond.hand, '2d');
    const g = p.img;
    const v = at3((i) => dot2(sub2(g[i][dom.elbow], g[i][dom.wrist]), dir) / fl, imp, p.n);
    out.wrist_lead_at_impact = measured(ctx, 'wrist_lead_at_impact', v, {
      source: '2d',
      frame: imp,
      joints: [dom.elbow, dom.wrist],
      factor: SOURCE_FACTOR.preferred2d,
    });
  } else if (p.worldAvailable && p.world) {
    const w = p.world;
    const dir = norm3(wristVelocity3D(p, cond.hand, imp));
    const fl = forearmLength(p, cond.hand, 'world');
    const v = at3((i) => dot3(sub3(w[i][dom.elbow], w[i][dom.wrist]), dir) / fl, imp, p.n);
    out.wrist_lead_at_impact = measured(ctx, 'wrist_lead_at_impact', v, {
      source: 'world',
      frame: imp,
      joints: [dom.elbow, dom.wrist],
      factor: SOURCE_FACTOR.worldFallback,
    });
  } else {
    out.wrist_lead_at_impact = unknown('wrist_lead_at_impact', 'no_world_landmarks');
  }

  // ---- 骨盤と肩の回転差（ワールド座標の水平面 x-z） ----
  if (p.worldAvailable && p.world) {
    const w = p.world;
    const sep = Array.from({ length: p.n }, (_, i) => {
      const h = sub3(w[i][LM.rightHip], w[i][LM.leftHip]);
      const s = sub3(w[i][LM.rightShoulder], w[i][LM.leftShoulder]);
      if (!isFinite3(h) || !isFinite3(s)) return NaN;
      return Math.abs(wrapDeg(yaw(s.x, s.z) - yaw(h.x, h.z)));
    });
    const k = argMax(sep, winStart, imp);
    out.hip_shoulder_separation_max = measured(ctx, 'hip_shoulder_separation_max', k >= 0 ? sep[k] : NaN, {
      source: 'world',
      frame: k >= 0 ? k : undefined,
      joints: trunkJoints,
      factor: SOURCE_FACTOR.world,
    });
  } else {
    out.hip_shoulder_separation_max = unknown('hip_shoulder_separation_max', 'no_world_landmarks');
  }

  // ---- 運動連鎖 ----
  const chainJoints = [...KEY_JOINTS.slice(0, 8), dom.index, dom.pinky];
  const chainFactor = SOURCE_FACTOR.world * fpsFactor;
  if (chain.status !== 'measured') {
    const reason = chain.reason ?? 'missing_landmarks';
    out.sequence_order_score = unknown('sequence_order_score', reason);
    out.sequence_gap_ms = unknown('sequence_gap_ms', reason);
    out.speed_gain_ratio = unknown('speed_gain_ratio', reason);
    out.arm_dominance_index = unknown('arm_dominance_index', reason);
  } else {
    const common = { source: 'world' as const, joints: chainJoints, factor: chainFactor };
    out.sequence_order_score = measured(ctx, 'sequence_order_score', chain.orderScore ?? NaN, {
      ...common,
      details: { peakT: chain.segments.map((s) => s.peakT ?? NaN) },
    });
    out.sequence_gap_ms = measured(ctx, 'sequence_gap_ms', chain.gapsMs ?? [], common);
    out.speed_gain_ratio = measured(ctx, 'speed_gain_ratio', chain.gainRatios ?? [], common);
    out.arm_dominance_index = measured(ctx, 'arm_dominance_index', chain.armDominance ?? NaN, {
      ...common,
      frame: imp,
    });
  }

  // ---- 信頼度 ----
  out.pose_confidence = {
    id: 'pose_confidence',
    unit: 'score',
    value: roundValue(pc.score, 'score'),
    status: 'measured',
    confidence: 1,
    details: { meanVisibility: roundValue(pc.meanVisibility, 'score'), missingRate: roundValue(pc.missingRate, 'score') },
  };

  // ---- 研究部の提案指標 ----
  out.wrist_flexion_at_impact = wristFlexionAtImpact(ctx);
  if (chain.status !== 'measured' || chain.segments[1].peakT == null) {
    out.trunk_peak_to_impact_ms = unknown('trunk_peak_to_impact_ms', chain.reason ?? 'missing_landmarks');
  } else if (p.fps < 59) {
    out.trunk_peak_to_impact_ms = unknown('trunk_peak_to_impact_ms', 'low_fps');
  } else {
    out.trunk_peak_to_impact_ms = measured(
      ctx,
      'trunk_peak_to_impact_ms',
      (p.t[imp] - chain.segments[1].peakT) * 1000,
      { source: 'world', frame: chain.segments[1].peakFrame ?? undefined, joints: trunkJoints, factor: SOURCE_FACTOR.world },
    );
  }

  return out;
}

/** 打球方向（画像の x の向き、+1 / -1、決められなければ 0） */
function hittingDirectionX(p: PreparedTrack, cond: Conditions, phases: Phases): number {
  const v = wristVelocity2D(p, cond.hand, phases.impactFrame);
  if (Number.isFinite(v.x) && Math.abs(v.x) > 1e-6) return Math.sign(v.x);
  const w = sideJoints(cond.hand).wrist;
  const d = p.img[phases.impactFrame][w].x - p.img[phases.loadingEndFrame][w].x;
  return Number.isFinite(d) && d !== 0 ? Math.sign(d) : 0;
}

/** 参考: ワールド座標での体の向きに対する体幹の傾き（左右・前後）の最大（deg） */
function bodyRelativeTrunk(p: PreparedTrack, start: number, end: number): Record<string, number | null> {
  if (!p.worldAvailable || !p.world) return { worldLateralTiltMax: null };
  let lat = -Infinity;
  for (let i = start; i <= end; i++) {
    const w = p.world[i];
    const s = norm3(sub3(mid3w(w, LM.leftShoulder, LM.rightShoulder), mid3w(w, LM.leftHip, LM.rightHip)));
    const l = sub3(w[LM.rightShoulder], w[LM.leftShoulder]);
    const lh = norm3({ x: l.x, y: 0, z: l.z });
    if (!isFinite3(s) || !isFinite3(lh)) continue;
    const up = { x: 0, y: -1, z: 0 };
    lat = Math.max(lat, Math.abs(Math.atan2(dot3(s, lh), dot3(s, up)) * RAD));
  }
  return { worldLateralTiltMax: Number.isFinite(lat) ? Math.round(lat * 10) / 10 : null };
}

/**
 * 研究部の提案指標 trunk_extension_world_max / trunk_lateral_tilt_world_max（rules.json 1.1.0 metrics）。
 * ワールド座標（y は下向き）で s＝正規化(両肩中点−両腰中点)、l＝右肩−左肩の水平成分（正規化）、up＝(0,−1,0)、
 * 前 f＝正規化(up × l)。反り ext＝atan2(−(s·f), s·up)、横の傾き lat＝atan2(s·l, s·up)（deg）。
 * l の水平成分が肩幅の30%未満のコマ、肩・腰4点のどれかが欠けたコマは NaN（除外）。
 */
export function worldTrunkAngles(
  p: Pick<PreparedTrack, 'n' | 'worldAvailable' | 'world' | 'detected' | 'missing'>,
  start: number,
  end: number,
): { ext: number[]; lat: number[] } | null {
  if (!p.worldAvailable || !p.world) return null;
  const ext = new Array<number>(p.n).fill(NaN);
  const lat = new Array<number>(p.n).fill(NaN);
  const up = { x: 0, y: -1, z: 0 };
  for (let i = Math.max(0, start); i <= Math.min(p.n - 1, end); i++) {
    const w = p.world[i];
    if (!w || !p.detected[i]) continue;
    if ([LM.leftShoulder, LM.rightShoulder, LM.leftHip, LM.rightHip].some((k) => p.missing[i]?.[k])) continue;
    const pts = [w[LM.leftShoulder], w[LM.rightShoulder], w[LM.leftHip], w[LM.rightHip]];
    if (pts.some((q) => !q || !isFinite3(q))) continue;
    const l = sub3(w[LM.rightShoulder], w[LM.leftShoulder]);
    const width = len3(l);
    const lhRaw = { x: l.x, y: 0, z: l.z };
    if (!(width > 0) || len3(lhRaw) < 0.3 * width) continue;
    const lh = norm3(lhRaw);
    const s = norm3(sub3(mid3w(w, LM.leftShoulder, LM.rightShoulder), mid3w(w, LM.leftHip, LM.rightHip)));
    if (!isFinite3(s)) continue;
    const f = norm3(cross3(up, lh));
    ext[i] = Math.atan2(-dot3(s, f), dot3(s, up)) * RAD;
    lat[i] = Math.atan2(dot3(s, lh), dot3(s, up)) * RAD;
  }
  return { ext, lat };
}

function mid3w(w: { x: number; y: number; z: number }[], a: number, b: number) {
  return { x: (w[a].x + w[b].x) / 2, y: (w[a].y + w[b].y) / 2, z: (w[a].z + w[b].z) / 2 };
}

/**
 * 研究部の提案指標 wrist_flexion_at_impact（rules.json metrics 参照）。
 * 打球コマ±1の中央値で、前腕ベクトル u（肘→手首）と手ベクトル v（手首→人差し指と小指の付け根の中点）のなす角（画像座標）。
 * 符号（手のひら側＝屈曲＝正）: 提案では親指と小指の左右関係から手のひらの向きを決めるとあるが、
 * 33点の手の点は粗いため、ここでは「片手バックハンドの打球時は手の甲がスイング方向を向く」ことを使い、
 * スイング方向と反対側に手が折れていれば屈曲（正）とする（フォアは逆）。スイング方向が画像の面に乗らないときは信頼度を下げる。
 * 欠損扱い: 手首・人差し指・小指のどれかの visibility が 0.6 未満、または前後3コマで手首が前腕長の50%以上飛ぶコマ。
 */
function wristFlexionAtImpact(ctx: Ctx): MetricValue {
  const { p, cond, phases } = ctx;
  const id = 'wrist_flexion_at_impact' as const;
  if (cond.stroke === 'backhand_two') return unknown(id, 'not_implemented');
  const j = sideJoints(cond.hand);
  const fl = forearmLength(p, cond.hand, '2d');
  const imp = phases.impactFrame;
  const palmSign = cond.stroke === 'forehand' ? 1 : -1;
  let inPlane = 1;

  const valueAt = (i: number): number => {
    if (i < 0 || i >= p.n || !p.detected[i]) return NaN;
    if ([j.wrist, j.index, j.pinky].some((k) => p.vis[i][k] < 0.6)) return NaN;
    for (let k = Math.max(1, i - 3); k <= Math.min(p.n - 1, i + 3); k++) {
      const a = p.rawImg[k - 1][j.wrist];
      const b = p.rawImg[k][j.wrist];
      if (isFinite2(a) && isFinite2(b) && len2(sub2(b, a)) >= 0.5 * fl) return NaN;
    }
    const g = p.rawImg[i];
    const u = sub2(g[j.wrist], g[j.elbow]);
    const v = sub2(mid2(g[j.index], g[j.pinky]), g[j.wrist]);
    const vel = wristVelocity2D(p, cond.hand, i);
    const uh = norm2(u);
    const vp = sub2(vel, scale2(uh, dot2(vel, uh)));
    if (i === imp) inPlane = len2(vel) > 0 ? len2(vp) / len2(vel) : 0;
    const theta = angle2(u, v);
    const side = Math.sign(cross2(u, v)) * Math.sign(cross2(u, vp));
    if (!Number.isFinite(theta) || side === 0) return Number.isFinite(theta) ? 0 : NaN;
    return theta * side * palmSign;
  };

  const center = valueAt(imp);
  if (!Number.isFinite(center)) return unknown(id, 'missing_landmarks');
  const vals = [valueAt(imp - 1), center, valueAt(imp + 1)].filter(Number.isFinite);
  const v = median(vals);
  return measured(ctx, id, v, {
    source: '2d',
    frame: imp,
    joints: [j.elbow, j.wrist, j.index, j.pinky],
    factor: (inPlane >= 0.5 ? 0.9 : 0.5) * 0.9,
    details: { swingInImagePlane: Math.round(inPlane * 100) / 100 },
  });
}
