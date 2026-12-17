/**
 * ラリー分析の合成データ：射影変換で描いたコートの画像、物理で飛ばしたボール（空気抵抗・バウンドつき）、
 * それに合わせた骨格（MediaPipe 33点、正規化座標）を作る。真値（打点・着地点・球速）も返す。
 */
import type { Landmark } from '../../../analysis/types';
import { COURT } from '../../config';
import { cameraCenter, lookAtCamera, projectPoint, type Camera } from '../../geometry';
import type { PersonPose, Pt, RgbaImage, ShotStroke, Side } from '../../types';

export type V3 = [number, number, number];

// ---------------- 乱数（再現できるように） ----------------
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

// ---------------- カメラ ----------------
/** 片側ベースラインの後方・やや高い位置のカメラ（スマホの標準レンズ相当、水平画角 約 72°） */
export function defaultCamera(width: number, height: number, opts: { roll?: number; eye?: V3; target?: V3 } = {}): Camera {
  const f = width * (440 / 640);
  return lookAtCamera(opts.eye ?? [0.4, -COURT.halfLength - 8, 4.2], opts.target ?? [0, 1.0, 0], f, width, height, opts.roll ?? 0);
}

/**
 * 同じカメラの解像度違い（画像を s 倍）。画像座標は画素の番号（画素 i の中心が i）で、エンジンと同じ。
 */
export function rescaleCamera(cam: Camera, s: number): Camera {
  return { ...cam, f: cam.f * s, cx: (cam.cx + 0.5) * s - 0.5, cy: (cam.cy + 0.5) * s - 0.5 };
}

/** 画像を (dx, dy) ずらした（手ブレ）カメラ */
export function shiftCamera(cam: Camera, dx: number, dy: number): Camera {
  return { ...cam, cx: cam.cx + dx, cy: cam.cy + dy };
}

// ---------------- コートの描画 ----------------
type Rgb = [number, number, number];
const LINE_HALF = 0.025;
const BASE_HALF = 0.05;

function onLine(X: number, Y: number): boolean {
  const HL = COURT.halfLength;
  const DW = COURT.doublesHalfWidth;
  const SW = COURT.singlesHalfWidth;
  const SL = COURT.serviceLineFromNet;
  if (Math.abs(X) <= DW + LINE_HALF) {
    if (Math.abs(Math.abs(Y) - HL) <= BASE_HALF) return true;
    if ((Math.abs(Math.abs(X) - DW) <= LINE_HALF || Math.abs(Math.abs(X) - SW) <= LINE_HALF) && Math.abs(Y) <= HL + LINE_HALF) return true;
  }
  if (Math.abs(X) <= SW + LINE_HALF && Math.abs(Math.abs(Y) - SL) <= LINE_HALF) return true;
  if (Math.abs(X) <= LINE_HALF && Math.abs(Y) <= SL) return true;
  if (Math.abs(X) <= LINE_HALF && Math.abs(Y) >= HL - 0.1 && Math.abs(Y) <= HL) return true; // センターマーク
  return false;
}

function colorAt(cam: Camera, C: number[], u: number, v: number, night: boolean): Rgb {
  const { R } = cam;
  const dc = [(u - cam.cx) / cam.f, (v - cam.cy) / cam.f, 1];
  const d = [
    R[0] * dc[0] + R[3] * dc[1] + R[6] * dc[2],
    R[1] * dc[0] + R[4] * dc[1] + R[7] * dc[2],
    R[2] * dc[0] + R[5] * dc[1] + R[8] * dc[2],
  ];
  const sky: Rgb = night ? [16, 18, 30] : [150, 175, 200];
  const fence: Rgb = night ? [22, 44, 78] : [32, 72, 112];
  let base: Rgb;
  let sGround = d[2] < 0 ? -C[2] / d[2] : Infinity;
  if (sGround === Infinity) {
    base = sky;
  } else {
    const X = C[0] + sGround * d[0];
    const Y = C[1] + sGround * d[1];
    const inCourt = Math.abs(X) <= COURT.doublesHalfWidth + 0.4 && Math.abs(Y) <= COURT.halfLength + 0.4;
    if (Math.abs(X) > 9 || Y > 18) {
      base = fence;
      sGround = Infinity;
    } else if (onLine(X, Y)) {
      base = night ? [200, 205, 215] : [236, 236, 232];
    } else if (inCourt) {
      base = night ? [36, 60, 116] : [52, 98, 160];
    } else {
      base = night ? [32, 72, 60] : [70, 130, 90];
    }
    if (night) {
      const lit = 0.75 + 0.25 * Math.cos(X * 0.35) * Math.cos(Y * 0.18); // 照明のむら
      base = [base[0] * lit, base[1] * lit, base[2] * lit];
    }
  }
  // ネット（y = 0 の面）
  if (d[1] > 0) {
    const sNet = -C[1] / d[1];
    if (sNet > 0 && sNet < sGround) {
      const X = C[0] + sNet * d[0];
      const Z = C[2] + sNet * d[2];
      const top = COURT.netHeightCenter + (Math.abs(X) / 6.4) * 0.15;
      if (Math.abs(X) <= 6.4 && Z >= 0 && Z <= top) {
        if (Z >= top - 0.06) return night ? [196, 196, 200] : [232, 232, 232];
        return [base[0] * 0.55, base[1] * 0.55, base[2] * 0.55];
      }
    }
  }
  return base;
}

/** コートの背景（float RGB、2×2 のスーパーサンプリング） */
export function renderCourt(cam: Camera, width: number, height: number, night: boolean): Float32Array {
  const out = new Float32Array(width * height * 3);
  const C = cameraCenter(cam);
  const offs = [-0.25, 0.25]; // 画素 i の中心が i
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (const oy of offs)
        for (const ox of offs) {
          const c = colorAt(cam, C, x + ox, y + oy, night);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      const i = (y * width + x) * 3;
      out[i] = r / 4;
      out[i + 1] = g / 4;
      out[i + 2] = b / 4;
    }
  return out;
}

/**
 * 手ブレ用：4 倍の細かさで描いた背景。shiftedFrame で 1/4 px 刻みにずらした「くっきりした」画像を作れる
 * （双線形で動かすとぼけて、実際のカメラと違ってしまうため）。
 */
export type FineBackground = { width: number; height: number; k: number; data: Uint8ClampedArray };

export function renderCourtFine(cam: Camera, width: number, height: number, night: boolean, k = 4): FineBackground {
  const fw = width * k;
  const fh = height * k;
  const data = new Uint8ClampedArray(fw * fh * 3);
  const C = cameraCenter(cam);
  for (let y = 0; y < fh; y++)
    for (let x = 0; x < fw; x++) {
      const c = colorAt(cam, C, (x + 0.5) / k - 0.5, (y + 0.5) / k - 0.5, night);
      const i = (y * fw + x) * 3;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
    }
  return { width, height, k, data };
}

export function shiftedFrame(fb: FineBackground, dx: number, dy: number, noise: number, gain: number, rand: () => number): RgbaImage {
  const { width: W, height: H, k, data } = fb;
  const fw = W * k;
  const fh = H * k;
  const ox = Math.round(dx * k);
  const oy = Math.round(dy * k);
  const out = new Uint8ClampedArray(W * H * 4);
  const inv = 1 / (k * k);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < k; j++) {
        const yy = Math.min(fh - 1, Math.max(0, y * k + j - oy));
        for (let i = 0; i < k; i++) {
          const xx = Math.min(fw - 1, Math.max(0, x * k + i - ox));
          const p = (yy * fw + xx) * 3;
          r += data[p];
          g += data[p + 1];
          b += data[p + 2];
        }
      }
      const o = (y * W + x) * 4;
      out[o] = r * inv * gain + (noise ? (rand() + rand() - 1) * noise : 0);
      out[o + 1] = g * inv * gain + (noise ? (rand() + rand() - 1) * noise : 0);
      out[o + 2] = b * inv * gain + (noise ? (rand() + rand() - 1) * noise : 0);
      out[o + 3] = 255;
    }
  return { width: W, height: H, data: out };
}

/**
 * カメラが動く動画用：基準のカメラと同じ位置・向きで、広い画角・細かい（scale 倍）パノラマを描く。
 * 手持ちのパン・ズーム・ゆれはカメラの回転と焦点距離の変化なので、各コマはこのパノラマの射影変換で作れる。
 */
export type Panorama = { cam: Camera; width: number; height: number; data: Uint8ClampedArray };

export function renderPanorama(cam: Camera, width: number, height: number, night: boolean): Panorama {
  const data = new Uint8ClampedArray(width * height * 3);
  const C = cameraCenter(cam);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = colorAt(cam, C, x, y, night);
      const i = (y * width + x) * 3;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
    }
  return { cam, width, height, data };
}

/** カメラ k のコマを、パノラマから（2×2 の副画素で平均して）作る。ノイズ・明るさの揺れも足す */
export function frameFromPanorama(pano: Panorama, cam: Camera, width: number, height: number, noise: number, gain: number, rand: () => number): RgbaImage {
  // 画素 → 光線（カメラ k）→ 世界 → パノラマのカメラ → 画素
  const P = pano.cam;
  const Kk = [1 / cam.f, 0, -cam.cx / cam.f, 0, 1 / cam.f, -cam.cy / cam.f, 0, 0, 1];
  const Rt = [cam.R[0], cam.R[3], cam.R[6], cam.R[1], cam.R[4], cam.R[7], cam.R[2], cam.R[5], cam.R[8]];
  const Kp = [P.f, 0, P.cx, 0, P.f, P.cy, 0, 0, 1];
  const mul = (a: number[], b: number[]) => {
    const o = new Array<number>(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
  };
  const M = mul(Kp, mul(P.R, mul(Rt, Kk)));
  const PW = pano.width;
  const PH = pano.height;
  const d = pano.data;
  const out = new Uint8ClampedArray(width * height * 4);
  const offs = [-0.25, 0.25];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (const oy of offs)
        for (const ox of offs) {
          const u = x + ox;
          const v = y + oy;
          const w = M[6] * u + M[7] * v + M[8];
          const sx = Math.min(PW - 1.001, Math.max(0, (M[0] * u + M[1] * v + M[2]) / w));
          const sy = Math.min(PH - 1.001, Math.max(0, (M[3] * u + M[4] * v + M[5]) / w));
          const x0 = sx | 0;
          const y0 = sy | 0;
          const fx = sx - x0;
          const fy = sy - y0;
          const i00 = (y0 * PW + x0) * 3;
          const i01 = i00 + PW * 3;
          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;
          r += d[i00] * w00 + d[i00 + 3] * w10 + d[i01] * w01 + d[i01 + 3] * w11;
          g += d[i00 + 1] * w00 + d[i00 + 4] * w10 + d[i01 + 1] * w01 + d[i01 + 4] * w11;
          b += d[i00 + 2] * w00 + d[i00 + 5] * w10 + d[i01 + 2] * w01 + d[i01 + 5] * w11;
        }
      const o = (y * width + x) * 4;
      out[o] = (r / 4) * gain + (noise ? (rand() + rand() - 1) * noise : 0);
      out[o + 1] = (g / 4) * gain + (noise ? (rand() + rand() - 1) * noise : 0);
      out[o + 2] = (b / 4) * gain + (noise ? (rand() + rand() - 1) * noise : 0);
      out[o + 3] = 255;
    }
  return { width, height, data: out };
}

/** カメラを、自分の座標軸のまわりに回す（yaw：右を向く・pitch：上を向く・roll：時計回り、ラジアン）。位置は変えない */
export function rotateCamera(cam: Camera, yaw: number, pitch: number, roll: number, fScale = 1): Camera {
  const C = cameraCenter(cam);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const mul = (a: number[], b: number[]) => {
    const o = new Array<number>(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
  };
  // カメラ座標（x 右・y 下・z 前）での回転。右を向くと点は画面の左へ動く
  const Ry = [cy, 0, -sy, 0, 1, 0, sy, 0, cy];
  const Rx = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
  const Rz = [cr, sr, 0, -sr, cr, 0, 0, 0, 1];
  const R = mul(Rz, mul(Rx, mul(Ry, cam.R)));
  const t = [-(R[0] * C[0] + R[1] * C[1] + R[2] * C[2]), -(R[3] * C[0] + R[4] * C[1] + R[5] * C[2]), -(R[6] * C[0] + R[7] * C[1] + R[8] * C[2])];
  return { ...cam, f: cam.f * fScale, R, t };
}

/** 背景（float RGB）を (dx, dy) ずらして RGBA にする（双線形）。ノイズ・明るさの揺れも足す */
export function toRgba(
  bg: Float32Array,
  width: number,
  height: number,
  opts: { dx?: number; dy?: number; noise?: number; gain?: number; rand?: () => number } = {},
): RgbaImage {
  const { dx = 0, dy = 0, noise = 0, gain = 1 } = opts;
  const r = opts.rand ?? Math.random;
  const data = new Uint8ClampedArray(width * height * 4);
  const shifted = dx !== 0 || dy !== 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (!shifted) {
        const i = (y * width + x) * 3;
        for (let c = 0; c < 3; c++) data[o + c] = bg[i + c] * gain + (noise ? (r() + r() - 1) * noise : 0);
      } else {
        const sx = Math.min(width - 1.001, Math.max(0, x - dx));
        const sy = Math.min(height - 1.001, Math.max(0, y - dy));
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        for (let c = 0; c < 3; c++) {
          const v =
            bg[(y0 * width + x0) * 3 + c] * (1 - fx) * (1 - fy) +
            bg[(y0 * width + x0 + 1) * 3 + c] * fx * (1 - fy) +
            bg[((y0 + 1) * width + x0) * 3 + c] * (1 - fx) * fy +
            bg[((y0 + 1) * width + x0 + 1) * 3 + c] * fx * fy;
          data[o + c] = v * gain + (noise ? (r() + r() - 1) * noise : 0);
        }
      }
      data[o + 3] = 255;
    }
  return { width, height, data };
}

/** ボールを描く（露光中の動きでぶれる・端は覆う面積でなめらかに） */
export function drawBall(img: RgbaImage, cam: Camera, positions: V3[], night: boolean): void {
  const color: Rgb = night ? [226, 234, 196] : [212, 232, 62];
  const { width: W, height: H, data } = img;
  const k = positions.length;
  const acc = new Map<number, number>();
  for (const P of positions) {
    const c = projectPoint(cam, P[0], P[1], P[2]);
    if (!c) continue;
    const R = cam.R;
    const zc = R[6] * P[0] + R[7] * P[1] + R[8] * P[2] + cam.t[2];
    const rad = (cam.f * 0.0335) / zc;
    const ext = Math.ceil(rad + 1);
    for (let y = Math.floor(c.y - ext); y <= Math.ceil(c.y + ext); y++)
      for (let x = Math.floor(c.x - ext); x <= Math.ceil(c.x + ext); x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        let cov = 0;
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++) {
            const px = x + (sx + 0.5) / 4 - 0.5;
            const py = y + (sy + 0.5) / 4 - 0.5;
            if ((px - c.x) ** 2 + (py - c.y) ** 2 <= rad * rad) cov++;
          }
        if (cov) acc.set(y * W + x, (acc.get(y * W + x) ?? 0) + cov / 16 / k);
      }
  }
  for (const [i, a0] of acc) {
    const a = Math.min(1, a0);
    for (let c = 0; c < 3; c++) data[i * 4 + c] = data[i * 4 + c] * (1 - a) + color[c] * a;
  }
}

// ---------------- ボールの物理 ----------------
const G = 9.81;
const K_DRAG = 0.02; // 0.5 ρ Cd A / m（テニスボールの目安）
const DT = 1 / 2000;

function accel(v: V3): V3 {
  const sp = Math.hypot(v[0], v[1], v[2]);
  return [-K_DRAG * sp * v[0], -K_DRAG * sp * v[1], -G - K_DRAG * sp * v[2]];
}

/** 打点から、時間 T で目標（地面）に落ちる初速を求める（空気抵抗ありの射撃法） */
function solveLaunch(p0: V3, target: Pt, T: number): V3 {
  let v: V3 = [(target.x - p0[0]) / T, (target.y - p0[1]) / T, (-p0[2] + 0.5 * G * T * T) / T];
  const n = Math.round(T / DT);
  for (let it = 0; it < 40; it++) {
    let p: V3 = [...p0];
    let vv: V3 = [...v];
    for (let i = 0; i < n; i++) {
      const a = accel(vv);
      vv = [vv[0] + a[0] * DT, vv[1] + a[1] * DT, vv[2] + a[2] * DT];
      p = [p[0] + vv[0] * DT, p[1] + vv[1] * DT, p[2] + vv[2] * DT];
    }
    const e = [target.x - p[0], target.y - p[1], -p[2]];
    v = [v[0] + e[0] / T, v[1] + e[1] / T, v[2] + e[2] / T];
    if (Math.hypot(e[0], e[1], e[2]) < 1e-4) break;
  }
  return v;
}

export type ShotSpec = {
  hitter: Side;
  stroke: ShotStroke;
  /** 着地の目標（m） */
  target: Pt;
  /** 打点→バウンドの時間（秒） */
  flight: number;
  /** バウンドから次の打球までの時間（秒） */
  afterBounce: number;
};

export type TrueShot = {
  hitter: Side;
  stroke: ShotStroke;
  hitT: number;
  hitPos: V3;
  bounceT: number;
  landing: Pt;
  /** 打った人の足元 */
  feet: Pt;
  /** アプリの定義の真値：足元→着地点の地上距離 ÷ 時間（km/h） */
  avgSpeedKmh: number;
  /** 参考：ボールの真下→着地点 ÷ 時間（km/h） */
  avgSpeedBallKmh: number;
  /** 参考：打った直後の速さ（km/h、レーダー相当） */
  launchKmh: number;
};

export type Rally = {
  ballAt: (t: number) => V3 | null;
  shots: TrueShot[];
  duration: number;
  /** 時刻 t の人物の骨格（3D、z 上） */
  peopleAt: (t: number) => { side: Side; joints: V3[] }[];
};

/** 打つ人の足元：利き手側（フォア）／反対側（バック）にボールが来るように立つ */
function feetFor(hitter: Side, stroke: ShotStroke, ball: V3, hand: 'right' | 'left'): Pt {
  const rightDir = hitter === 'near' ? 1 : -1; // 手前の人は奥を向く（右手側 = +x）
  const handDir = hand === 'right' ? rightDir : -rightDir;
  let side = 0;
  if (stroke === 'forehand') side = handDir;
  else if (stroke === 'backhand_one' || stroke === 'backhand_two') side = -handDir;
  else side = handDir * 0.3;
  const back = hitter === 'near' ? -1 : 1;
  return { x: ball[0] - side * 0.75, y: ball[1] + back * (stroke === 'serve' ? 0.2 : 0.35) };
}

export function simulateRally(firstHit: V3, specs: ShotSpec[], hand: 'right' | 'left' = 'right', t0 = 1.0): Rally {
  const samples: { t: number; p: V3 }[] = [];
  const shots: TrueShot[] = [];
  let t = t0;
  if (specs[0]?.stroke === 'serve') {
    // トス：打点の 0.45m 上まで上げて、落ちてきたところを打つ
    const apex = firstHit[2] + 0.45;
    const z0 = 1.5;
    const tUp = Math.sqrt((2 * (apex - z0)) / G);
    const tDown = Math.sqrt((2 * 0.45) / G);
    const tStart = t0 - tUp - tDown;
    for (let q = tStart; q < t0 - 1e-9; q += DT) {
      const u = q - tStart;
      samples.push({ t: q, p: [firstHit[0], firstHit[1], z0 + G * tUp * u - 0.5 * G * u * u] });
    }
  }
  let hitPos = firstHit;
  for (let k = 0; k < specs.length; k++) {
    const sp = specs[k];
    const v0 = solveLaunch(hitPos, sp.target, sp.flight);
    let p: V3 = [...hitPos];
    let v: V3 = [...v0];
    const hitT = t;
    let bounceT: number | null = null;
    let landing: Pt | null = null;
    const end = hitT + sp.flight + sp.afterBounce;
    let tt = hitT;
    while (tt < end - 1e-9) {
      samples.push({ t: tt, p: [...p] });
      const a = accel(v);
      v = [v[0] + a[0] * DT, v[1] + a[1] * DT, v[2] + a[2] * DT];
      p = [p[0] + v[0] * DT, p[1] + v[1] * DT, p[2] + v[2] * DT];
      tt += DT;
      if (p[2] < 0 && v[2] < 0) {
        if (bounceT == null) {
          bounceT = tt;
          landing = { x: p[0], y: p[1] };
        }
        p[2] = -p[2] * 0.75;
        v = [v[0] * 0.7, v[1] * 0.7, -v[2] * 0.75];
      }
    }
    const feet = feetFor(sp.hitter, sp.stroke, hitPos, hand);
    const T = bounceT! - hitT;
    shots.push({
      hitter: sp.hitter,
      stroke: sp.stroke,
      hitT,
      hitPos,
      bounceT: bounceT!,
      landing: landing!,
      feet,
      avgSpeedKmh: (Math.hypot(landing!.x - feet.x, landing!.y - feet.y) / T) * 3.6,
      avgSpeedBallKmh: (Math.hypot(landing!.x - hitPos[0], landing!.y - hitPos[1]) / T) * 3.6,
      launchKmh: Math.hypot(v0[0], v0[1], v0[2]) * 3.6,
    });
    t = end;
    hitPos = [...p];
    if (k === specs.length - 1) samples.push({ t: tt, p: [...p] });
  }
  const duration = t + 0.6;
  const ballAt = (q: number): V3 | null => {
    if (q < samples[0].t || q > samples[samples.length - 1].t) return null;
    let lo = 0;
    let hi = samples.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (samples[m].t <= q) lo = m;
      else hi = m;
    }
    const a = samples[lo];
    const b = samples[hi];
    const f = b.t > a.t ? (q - a.t) / (b.t - a.t) : 0;
    return [a.p[0] + (b.p[0] - a.p[0]) * f, a.p[1] + (b.p[1] - a.p[1]) * f, a.p[2] + (b.p[2] - a.p[2]) * f];
  };
  const peopleAt = (q: number) => {
    const out: { side: Side; joints: V3[] }[] = [];
    for (const side of ['near', 'far'] as Side[]) {
      const mine = shots.filter((s) => s.hitter === side);
      if (!mine.length) continue;
      let feet = mine[0].feet;
      let shot: TrueShot | null = null;
      for (let i = 0; i < mine.length; i++) {
        if (q >= mine[i].hitT) feet = mine[i].feet;
        if (i + 1 < mine.length && q > mine[i].hitT && q < mine[i + 1].hitT) {
          const f = (q - mine[i].hitT) / (mine[i + 1].hitT - mine[i].hitT);
          feet = { x: mine[i].feet.x + (mine[i + 1].feet.x - mine[i].feet.x) * f, y: mine[i].feet.y + (mine[i + 1].feet.y - mine[i].feet.y) * f };
        }
        if (Math.abs(q - mine[i].hitT) < 0.12) shot = mine[i];
      }
      const ball = shot ? ballAt(Math.max(q, shot.hitT)) : null;
      out.push({ side, joints: skeleton(side, feet, shot ? shot.stroke : null, ball, hand) });
    }
    return out;
  };
  return { ballAt, shots, duration, peopleAt };
}

/** MediaPipe の 33 点に相当する 3D の点（m、z 上） */
export function skeleton(side: Side, feet: Pt, stroke: ShotStroke | null, ball: V3 | null, hand: 'right' | 'left'): V3[] {
  const r = side === 'near' ? 1 : -1; // 体の右手側の x の向き
  const fwd = side === 'near' ? 1 : -1; // 体の前の y の向き
  const at = (lat: number, z: number, front = 0): V3 => [feet.x + r * lat, feet.y + fwd * front, z];
  const J: V3[] = new Array(33);
  const head = at(0, 1.65, 0.05);
  for (let i = 0; i <= 10; i++) J[i] = head;
  J[11] = at(-0.2, 1.45);
  J[12] = at(0.2, 1.45);
  J[13] = at(-0.3, 1.15, 0.1);
  J[14] = at(0.3, 1.15, 0.1);
  J[15] = at(-0.25, 0.95, 0.3);
  J[16] = at(0.25, 0.95, 0.3);
  J[23] = at(-0.12, 0.95);
  J[24] = at(0.12, 0.95);
  J[25] = at(-0.15, 0.5, 0.05);
  J[26] = at(0.15, 0.5, 0.05);
  J[27] = at(-0.15, 0.08);
  J[28] = at(0.15, 0.08);
  J[29] = at(-0.15, 0.03, -0.05);
  J[30] = at(0.15, 0.03, -0.05);
  J[31] = at(-0.15, 0.02, 0.12);
  J[32] = at(0.15, 0.02, 0.12);
  if (stroke && ball) {
    const dom = hand === 'right' ? 16 : 15;
    const off = hand === 'right' ? 15 : 16;
    // 手首はボールから体の方へ 0.4m（ラケットの分）
    const dx = feet.x - ball[0];
    const dy = feet.y - ball[1];
    const dn = Math.hypot(dx, dy) || 1;
    const wrist: V3 = stroke === 'serve' ? [ball[0], ball[1], ball[2] - 0.45] : [ball[0] + (dx / dn) * 0.4, ball[1] + (dy / dn) * 0.4, ball[2]];
    J[dom] = wrist;
    if (stroke === 'backhand_two') J[off] = [wrist[0] + 0.05, wrist[1], wrist[2] + 0.05];
    else if (stroke === 'serve') J[off] = at(hand === 'right' ? -0.25 : 0.25, 1.2, 0.2);
  }
  for (const i of [17, 19, 21]) J[i] = J[15];
  for (const i of [18, 20, 22]) J[i] = J[16];
  return J;
}

export function poseToLandmarks(cam: Camera, joints: V3[], width: number, height: number): PersonPose {
  return joints.map((P): Landmark => {
    const p = projectPoint(cam, P[0], P[1], P[2]);
    return p ? { x: p.x / width, y: p.y / height, z: 0, visibility: 0.95 } : { x: 0, y: 0, z: 0, visibility: 0 };
  });
}

/** 標準の合成ラリー（自分のサーブ＋7球） */
export function standardRally(hand: 'right' | 'left' = 'right'): Rally {
  const specs: ShotSpec[] = [
    { hitter: 'near', stroke: 'serve', target: { x: -2.4, y: 5.2 }, flight: 0.62, afterBounce: 0.55 },
    { hitter: 'far', stroke: 'forehand', target: { x: 1.8, y: -8.5 }, flight: 1.05, afterBounce: 0.5 },
    { hitter: 'near', stroke: 'forehand', target: { x: -2.8, y: 9.6 }, flight: 0.95, afterBounce: 0.55 },
    { hitter: 'far', stroke: 'backhand_two', target: { x: -2.0, y: -9.0 }, flight: 1.1, afterBounce: 0.5 },
    { hitter: 'near', stroke: 'backhand_two', target: { x: 2.6, y: 6.5 }, flight: 0.9, afterBounce: 0.55 },
    { hitter: 'far', stroke: 'forehand', target: { x: 0.4, y: -10.2 }, flight: 1.0, afterBounce: 0.5 },
    { hitter: 'near', stroke: 'backhand_one', target: { x: 0.3, y: 8.0 }, flight: 0.95, afterBounce: 0.55 },
    { hitter: 'far', stroke: 'forehand', target: { x: 3.0, y: -9.4 }, flight: 1.0, afterBounce: 0.6 },
  ];
  return simulateRally([0.6, -COURT.halfLength - 0.15, 2.65], specs, hand);
}

/** 相手のサーブから始まるラリー */
export function opponentServeRally(hand: 'right' | 'left' = 'right'): Rally {
  const specs: ShotSpec[] = [
    { hitter: 'far', stroke: 'serve', target: { x: 2.2, y: -5.0 }, flight: 0.6, afterBounce: 0.5 },
    { hitter: 'near', stroke: 'forehand', target: { x: -1.5, y: 9.0 }, flight: 1.0, afterBounce: 0.55 },
    { hitter: 'far', stroke: 'forehand', target: { x: -2.5, y: -8.0 }, flight: 1.0, afterBounce: 0.5 },
    { hitter: 'near', stroke: 'backhand_two', target: { x: -3.0, y: 10.5 }, flight: 1.05, afterBounce: 0.6 },
  ];
  return simulateRally([-0.7, COURT.halfLength + 0.2, 2.7], specs, hand);
}
