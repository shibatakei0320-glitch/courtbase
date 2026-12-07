/**
 * テスト用の合成骨格データ。
 *
 * 簡単な剛体リンクの人体モデルを時間の関数として動かし、MediaPipe と同じ形（33点の画像正規化座標＋ワールド座標）で出す。
 * 各部位の回転は tanh 型の遷移（速度のピークが中心時刻 tc に来る）で与えるので、
 * 「骨盤→体幹→上腕→前腕→手」のピークの順番やタイミングを狙って作れる。
 *
 * 選手座標: X = 打つ方向（前）、Y = 上、Z = 右（+X を向いたときの右）。単位 m。
 */
import type { Landmark, PoseFrame, PoseTrack, View, WorldLandmark } from '../../types';

type V = { x: number; y: number; z: number };
const v = (x: number, y: number, z: number): V => ({ x, y, z });
const add = (a: V, b: V): V => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: V, b: V): V => v(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a: V, s: number): V => v(a.x * s, a.y * s, a.z * s);
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V, b: V): V => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const norm = (a: V): V => mul(a, 1 / Math.hypot(a.x, a.y, a.z));
const D = Math.PI / 180;
const UP = v(0, 1, 0);

/** a から b へ、tc で速度が最大になる滑らかな遷移 */
export const tr = (t: number, a: number, b: number, tc: number, w: number) =>
  a + (b - a) * 0.5 * (1 + Math.tanh((t - tc) / w));

/** キーフレーム間を smoothstep でつなぐ */
export function keys(t: number, pts: [number, number][]): number {
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [t0, v0] = pts[i - 1];
    const [t1, v1] = pts[i];
    if (t <= t1) {
      const s = (t - t0) / (t1 - t0);
      return v0 + (v1 - v0) * s * s * (3 - 2 * s);
    }
  }
  return pts[pts.length - 1][1];
}

/** ある時刻の姿勢（角度は deg） */
export type BodyState = {
  /** 前膝（=両膝）の屈曲 */
  kneeFlex: number;
  /** 骨盤の向き（0 = 打つ方向を向く、正 = 横向き〜背中を向ける側） */
  pelvisYaw: number;
  trunkYaw: number;
  /** 体幹の後方への反り（打つ方向と反対へ倒れる） */
  trunkExtension: number;
  /** 体幹の左右傾き（正 = 利き手の反対側へ倒れる） */
  trunkLateralTilt: number;
  /** 利き腕: 上腕の外転（体幹の下向きからの角） */
  armAbduction: number;
  /** 利き腕: 上腕の向きの面（0 = 真横、90 = 前、180 = 体の反対側） */
  armPlane: number;
  elbowFlex: number;
  /** 前腕を曲げる向き: 'up-back'（サーブのトロフィー）か 'trailing'（スイングの後ろ側） */
  forearmBend: 'up-back' | 'trailing';
  /** 手首の屈曲（正 = 前へ折れる） */
  wristFlex: number;
  /** 反対の腕の外転 */
  offArmAbduction: number;
  /** 膝が出る向き（選手座標の水平方向の角度、0 = 打つ方向）。省略時は骨盤の向き */
  kneeDirection?: number;
};

export type SynthOptions = {
  fps?: number;
  duration?: number;
  view?: View;
  hand?: 'right' | 'left';
  width?: number;
  height?: number;
  /** 画像の座標に足すノイズ（画素の標準偏差） */
  noisePx?: number;
  /** ワールド座標に足すノイズ（m） */
  noiseWorld?: number;
  visibility?: number;
  /** 人物が見つからない扱いにするコマ番号 */
  dropFrames?: number[];
  /** ワールド座標を出さない */
  noWorld?: boolean;
  seed?: number;
  /**
   * スマホの傾き（deg）。カメラ座標（画像・ワールドの両方）を回す。
   * roll: 光軸まわり（画面の中で傾く。正 = 画像で反時計回りに見える向きにカメラを回す）、
   * pitch: 左右の軸まわり（上下に傾ける。正 = カメラを上に向ける）。
   * MediaPipe のワールド座標の軸がカメラに沿う（重力に沿わない）という見立て（qa-report 6章）を再現する。
   */
  cameraRoll?: number;
  cameraPitch?: number;
};

/** カメラの傾きで、カメラ座標を回す（カメラが傾く＝写る世界が逆に回る） */
function tiltCamera(c: { x: number; y: number; depth: number }, rollDeg: number, pitchDeg: number) {
  const r = -rollDeg * D;
  const p = -pitchDeg * D;
  // roll（光軸＝depth まわり）
  const x1 = c.x * Math.cos(r) - c.y * Math.sin(r);
  const y1 = c.x * Math.sin(r) + c.y * Math.cos(r);
  // pitch（x 軸まわり）
  const y2 = y1 * Math.cos(p) - c.depth * Math.sin(p);
  const d2 = y1 * Math.sin(p) + c.depth * Math.cos(p);
  return { x: x1, y: y2, depth: d2 };
}

const L_THIGH = 0.45;
const L_SHANK = 0.45;
const L_UPPER = 0.3;
const L_FORE = 0.27;
const HIP_HALF = 0.1;
const SHOULDER_HALF = 0.19;
const TRUNK = 0.5;

/** 右利きの選手座標で 33 点を作る */
export function buildSkeleton(s: BodyState): V[] {
  const P: V[] = new Array(33);
  // 脚（足首は腰の真下、膝は骨盤の前方向へ出る）
  const legLen = (L_THIGH + L_SHANK) / 2;
  const hipH = 2 * legLen * Math.cos((s.kneeFlex * D) / 2) + 0.08;
  const hip = v(0, hipH, 0);
  const dP = v(Math.cos(s.pelvisYaw * D), 0, Math.sin(s.pelvisYaw * D));
  const rP = cross(dP, UP);
  const hips = { L: add(hip, mul(rP, -HIP_HALF)), R: add(hip, mul(rP, HIP_HALF)) };
  for (const side of ['L', 'R'] as const) {
    const hj = hips[side];
    const ankle = v(hj.x, 0.08, hj.z);
    const mid = mul(add(hj, ankle), 0.5);
    const kDir = s.kneeDirection != null ? v(Math.cos(s.kneeDirection * D), 0, Math.sin(s.kneeDirection * D)) : dP;
    const knee = add(mid, mul(kDir, legLen * Math.sin((s.kneeFlex * D) / 2)));
    const heel = add(ankle, add(mul(dP, -0.05), v(0, -0.05, 0)));
    const toe = add(ankle, add(mul(dP, 0.15), v(0, -0.07, 0)));
    const o = side === 'L' ? 0 : 1;
    P[23 + o] = hj;
    P[25 + o] = knee;
    P[27 + o] = ankle;
    P[29 + o] = heel;
    P[31 + o] = toe;
  }
  // 体幹
  const dT = v(Math.cos(s.trunkYaw * D), 0, Math.sin(s.trunkYaw * D));
  const rT = cross(dT, UP);
  const spine = norm(
    add(add(UP, mul(dT, -Math.tan(s.trunkExtension * D))), mul(rT, -Math.tan(s.trunkLateralTilt * D))),
  );
  const rTs = norm(sub(rT, mul(spine, dot(rT, spine))));
  const fTs = cross(spine, rTs);
  const sMid = add(hip, mul(spine, TRUNK));
  const shL = add(sMid, mul(rTs, -SHOULDER_HALF));
  const shR = add(sMid, mul(rTs, SHOULDER_HALF));
  P[11] = shL;
  P[12] = shR;
  // 頭
  const nose = add(add(sMid, mul(spine, 0.22)), mul(fTs, 0.09));
  P[0] = nose;
  P[1] = add(add(nose, mul(spine, 0.03)), mul(rTs, -0.015));
  P[2] = add(add(nose, mul(spine, 0.03)), mul(rTs, -0.03));
  P[3] = add(add(nose, mul(spine, 0.03)), mul(rTs, -0.045));
  P[4] = add(add(nose, mul(spine, 0.03)), mul(rTs, 0.015));
  P[5] = add(add(nose, mul(spine, 0.03)), mul(rTs, 0.03));
  P[6] = add(add(nose, mul(spine, 0.03)), mul(rTs, 0.045));
  P[7] = add(add(sMid, mul(spine, 0.2)), mul(rTs, -0.07));
  P[8] = add(add(sMid, mul(spine, 0.2)), mul(rTs, 0.07));
  P[9] = add(add(nose, mul(spine, -0.04)), mul(rTs, -0.025));
  P[10] = add(add(nose, mul(spine, -0.04)), mul(rTs, 0.025));
  // 利き腕（右）
  const a = s.armAbduction * D;
  const b = s.armPlane * D;
  const down = mul(spine, -1);
  const u = norm(add(mul(down, Math.cos(a)), mul(add(mul(rTs, Math.cos(b)), mul(fTs, Math.sin(b))), Math.sin(a))));
  const elbow = add(shR, mul(u, L_UPPER));
  let ref: V;
  if (s.forearmBend === 'up-back') ref = add(spine, mul(fTs, -0.6));
  else ref = add(mul(rTs, -Math.sin(b)), mul(fTs, Math.cos(b))); // ∂u/∂β 方向（スイングの後ろ側）
  let wv = sub(ref, mul(u, dot(ref, u)));
  if (Math.hypot(wv.x, wv.y, wv.z) < 1e-6) wv = fTs;
  const w = norm(wv);
  const e = s.elbowFlex * D;
  const f = norm(add(mul(u, Math.cos(e)), mul(w, Math.sin(e))));
  const wrist = add(elbow, mul(f, L_FORE));
  const fwd = norm(sub(fTs, mul(f, dot(fTs, f))));
  const hd = norm(add(mul(f, Math.cos(s.wristFlex * D)), mul(fwd, Math.sin(s.wristFlex * D))));
  const across = norm(cross(f, fwd));
  P[14] = elbow;
  P[16] = wrist;
  P[18] = add(add(wrist, mul(hd, 0.08)), mul(across, -0.02)); // pinky
  P[20] = add(add(wrist, mul(hd, 0.09)), mul(across, 0.02)); // index
  P[22] = add(add(wrist, mul(hd, 0.05)), mul(across, 0.035)); // thumb
  // 反対の腕（左）: 体の横で上下するだけ
  const a2 = s.offArmAbduction * D;
  const u2 = norm(add(mul(down, Math.cos(a2)), mul(add(mul(rTs, -0.3), mul(fTs, 0.95)), Math.sin(a2))));
  const elbow2 = add(shL, mul(u2, L_UPPER));
  const wrist2 = add(elbow2, mul(u2, L_FORE));
  P[13] = elbow2;
  P[15] = wrist2;
  P[17] = add(wrist2, mul(u2, 0.08));
  P[19] = add(wrist2, mul(u2, 0.09));
  P[21] = add(wrist2, mul(u2, 0.05));
  return P;
}

/** 選手座標 → カメラ座標（x 右、y 上、depth 大きいほどカメラから遠い） */
function toCamera(p: V, view: View): { x: number; y: number; depth: number } {
  if (view === 'side') return { x: p.x, y: p.y, depth: -p.z }; // カメラは選手の右側（+Z）
  if (view === 'back') return { x: p.z, y: p.y, depth: p.x }; // カメラは後ろ（-X）
  return { x: -p.z, y: p.y, depth: -p.x }; // 正面（+X）
}

const MIRROR_PAIRS: [number, number][] = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22],
  [23, 24], [25, 26], [27, 28], [29, 30], [31, 32],
];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function synthTrack(stateAt: (t: number) => BodyState, opts: SynthOptions = {}): PoseTrack {
  const fps = opts.fps ?? 60;
  const duration = opts.duration ?? 2;
  const view = opts.view ?? 'side';
  const width = opts.width ?? 1080;
  const height = opts.height ?? 1920;
  const S = 450; // px / m
  const rand = mulberry32(opts.seed ?? 1);
  const gauss = () => {
    const u1 = Math.max(1e-12, rand());
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rand());
  };
  const drop = new Set(opts.dropFrames ?? []);
  const frames: PoseFrame[] = [];
  const n = Math.round(duration * fps) + 1;
  for (let i = 0; i < n; i++) {
    const t = i / fps;
    if (drop.has(i)) {
      frames.push({ t, landmarks: [] });
      continue;
    }
    let pts = buildSkeleton(stateAt(t));
    if (opts.hand === 'left') {
      pts = pts.map((p) => v(p.x, p.y, -p.z));
      const m = pts.slice();
      for (const [l, r] of MIRROR_PAIRS) {
        m[l] = pts[r];
        m[r] = pts[l];
      }
      pts = m;
    }
    const roll = opts.cameraRoll ?? 0;
    const pitch = opts.cameraPitch ?? 0;
    const cam = pts.map((p) => {
      const c = toCamera(p, view);
      return roll || pitch ? tiltCamera(c, roll, pitch) : c;
    });
    const hipC = { x: (cam[23].x + cam[24].x) / 2, y: (cam[23].y + cam[24].y) / 2, depth: (cam[23].depth + cam[24].depth) / 2 };
    const nPx = opts.noisePx ?? 0;
    const nW = opts.noiseWorld ?? 0;
    const landmarks: Landmark[] = cam.map((c) => ({
      x: (width / 2 + c.x * S + gauss() * nPx) / width,
      y: (height * 0.8 - c.y * S + gauss() * nPx) / height,
      z: ((c.depth - hipC.depth) * S) / width,
      visibility: opts.visibility ?? 0.95,
    }));
    const frame: PoseFrame = { t, landmarks };
    if (!opts.noWorld) {
      frame.world = cam.map(
        (c): WorldLandmark => ({
          x: c.x - hipC.x + gauss() * nW,
          y: -(c.y - hipC.y) + gauss() * nW,
          z: c.depth - hipC.depth + gauss() * nW,
        }),
      );
    }
    frames.push(frame);
  }
  return { fps, width, height, frames };
}

// ---------------- サーブ ----------------

export type ServeOptions = {
  /** 前膝の最大屈曲（トロフィー） */
  kneeFlexMax?: number;
  /** 各部位の角速度ピークの中心時刻 */
  tPelvis?: number;
  tTrunk?: number;
  tUpper?: number;
  tFore?: number;
  tHand?: number;
  /** 骨盤・体幹の回転量（deg） */
  pelvisTurn?: number;
  trunkTurn?: number;
  trunkExtensionMax?: number;
  trunkLateralTiltMax?: number;
  /** トロフィーでの上腕の外転（90 = 肩の高さ） */
  trophyAbduction?: number;
  /** 打球時の上腕の外転 */
  impactAbduction?: number;
};

export const TROPHY_T = 0.95;

export function serveState(o: ServeOptions = {}) {
  const kneeMax = o.kneeFlexMax ?? 50;
  const tP = o.tPelvis ?? 1.15;
  const tT = o.tTrunk ?? 1.22;
  const tU = o.tUpper ?? 1.29;
  const tF = o.tFore ?? 1.35;
  const tH = o.tHand ?? 1.4;
  const pelvisTurn = o.pelvisTurn ?? 60;
  const trunkTurn = o.trunkTurn ?? 90;
  const ext = o.trunkExtensionMax ?? 20;
  const tilt = o.trunkLateralTiltMax ?? 25;
  const trophyAbd = o.trophyAbduction ?? 95;
  const impactAbd = o.impactAbduction ?? 165;
  return (t: number): BodyState => ({
    kneeFlex: keys(t, [
      [0, 8],
      [0.3, 8],
      [TROPHY_T, kneeMax],
      [TROPHY_T + 0.3, 4],
      [1.6, 4],
      [1.9, 15],
    ]),
    // 実際のサーブでは膝は打つ方向寄りに出る（真横のカメラで膝の曲げが見える向き）
    kneeDirection: 20,
    pelvisYaw: tr(t, 70, 70 - pelvisTurn, tP, 0.08),
    trunkYaw: tr(t, 90, 90 - trunkTurn, tT, 0.07),
    trunkExtension: keys(t, [
      [0, 0],
      [0.4, 0],
      [TROPHY_T, ext],
      [tT, ext * 0.6],
      [1.6, -15],
    ]),
    trunkLateralTilt: keys(t, [
      [0, 0],
      [0.4, 0],
      [TROPHY_T, tilt * 0.6],
      [1.35, tilt],
      [1.8, 5],
    ]),
    armAbduction: t < TROPHY_T ? keys(t, [[0, 20], [0.3, 20], [TROPHY_T, trophyAbd]]) : tr(t, trophyAbd, impactAbd, tU, 0.045),
    armPlane: t < TROPHY_T ? keys(t, [[0, 60], [0.3, 60], [TROPHY_T, -30]]) : tr(t, -30, 20, tU, 0.045),
    elbowFlex: t < TROPHY_T ? keys(t, [[0, 15], [0.3, 15], [TROPHY_T, 100]]) : tr(t, 100, 8, tF, 0.025),
    forearmBend: 'up-back',
    wristFlex: tr(t, -40, 30, tH, 0.02),
    offArmAbduction: keys(t, [
      [0, 20],
      [0.3, 20],
      [TROPHY_T, 165],
      [1.4, 40],
    ]),
  });
}

/** 理想に近いサーブ（膝を十分曲げ、骨盤→体幹→上腕→前腕→手の順にピーク） */
export const idealServe = (opts: SynthOptions = {}, o: ServeOptions = {}) => synthTrack(serveState(o), opts);

/** 腕打ちのサーブ（骨盤・体幹がほとんど回らず、ピークも遅れて順序が崩れる） */
export const armOnlyServe = (opts: SynthOptions = {}, o: ServeOptions = {}) =>
  synthTrack(
    serveState({
      pelvisTurn: 15,
      trunkTurn: 25,
      tPelvis: 1.38,
      tTrunk: 1.36,
      tUpper: 1.31,
      tFore: 1.27,
      tHand: 1.4,
      ...o,
    }),
    opts,
  );

/** 膝をほとんど曲げないサーブ */
export const stiffKneeServe = (opts: SynthOptions = {}, o: ServeOptions = {}) =>
  synthTrack(serveState({ kneeFlexMax: 6, ...o }), opts);

// ---------------- 片手バックハンド ----------------

export type BackhandOptions = { elbowFlexAtImpact?: number; tSwing?: number };

/** 右利きの片手バックハンド: 体の左側から前へ、腕を水平に振る */
export function backhandState(o: BackhandOptions = {}) {
  const tS = o.tSwing ?? 1.2;
  const e = o.elbowFlexAtImpact ?? 5;
  return (t: number): BodyState => ({
    kneeFlex: keys(t, [
      [0, 10],
      [0.8, 30],
      [1.3, 20],
    ]),
    pelvisYaw: tr(t, -70, -30, tS - 0.08, 0.07),
    trunkYaw: tr(t, -100, -20, tS - 0.04, 0.06),
    trunkExtension: 0,
    trunkLateralTilt: 0,
    armAbduction: 80,
    armPlane: tr(t, 175, 60, tS, 0.05),
    elbowFlex: keys(t, [
      [0, 40],
      [0.8, 40],
      [tS - 0.05, e],
    ]),
    forearmBend: 'trailing',
    wristFlex: 0,
    offArmAbduction: 30,
  });
}

export const backhandOne = (opts: SynthOptions = {}, o: BackhandOptions = {}) =>
  synthTrack(backhandState(o), { duration: 1.8, ...opts });
