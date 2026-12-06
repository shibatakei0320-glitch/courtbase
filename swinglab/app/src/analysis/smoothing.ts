/**
 * 前処理: 欠損の補間とローパス（2次 Butterworth のゼロ位相フィルタ）。
 */
import { NUM_LANDMARKS } from './landmarks';
import type { V2, V3 } from './math';
import { median } from './math';
import type { PoseTrack } from './types';

export type PreparedTrack = {
  n: number;
  fps: number;
  /** 各コマの時刻（秒） */
  t: number[];
  width: number;
  height: number;
  /** 画素座標（x×width, y×height）。補間・ローパス後。測れない点は NaN */
  img: V2[][];
  /** 画素座標（補間・ローパス前。人物が見つからないコマは NaN） */
  rawImg: V2[][];
  /** ワールド座標（m）。worldAvailable が false なら null */
  world: V3[][] | null;
  worldAvailable: boolean;
  /** 元の可視度（人物が見つからないコマは 0） */
  vis: number[][];
  /** 人物が見つかったコマ */
  detected: boolean[];
  /** 補間後も値がない点 */
  missing: boolean[][];
  cutoffHz: number | null;
};

export type SmoothingOptions = {
  cutoffHz?: number;
  minVisibility?: number;
  maxGapSec?: number;
};

/** 欠損（NaN）を線形補間する。maxGap コマより長い欠損と、両端の maxGap コマを超える部分は NaN のまま。 */
export function fillGaps(values: number[], maxGap: number): number[] {
  const out = values.slice();
  const n = out.length;
  let i = 0;
  while (i < n) {
    if (Number.isFinite(out[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !Number.isFinite(out[j])) j++;
    const len = j - i;
    const left = i - 1;
    const right = j;
    if (len <= maxGap) {
      if (left >= 0 && right < n) {
        for (let k = i; k < j; k++) out[k] = out[left] + ((out[right] - out[left]) * (k - left)) / (right - left);
      } else if (left >= 0) {
        for (let k = i; k < j; k++) out[k] = out[left];
      } else if (right < n) {
        for (let k = i; k < j; k++) out[k] = out[right];
      }
    }
    i = j;
  }
  return out;
}

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

/** 2次 Butterworth ローパスの係数（双一次変換） */
export function butterworth2(cutoffHz: number, fs: number): Biquad {
  const wc = Math.tan((Math.PI * cutoffHz) / fs);
  const k = 1 + Math.SQRT2 * wc + wc * wc;
  const b0 = (wc * wc) / k;
  return { b0, b1: 2 * b0, b2: b0, a1: (2 * (wc * wc - 1)) / k, a2: (1 - Math.SQRT2 * wc + wc * wc) / k };
}

function filterOnce(x: number[], c: Biquad): number[] {
  const y = new Array<number>(x.length);
  // 定常状態から始める（DC ゲイン 1）
  let x1 = x[0];
  let x2 = x[0];
  let y1 = x[0];
  let y2 = x[0];
  for (let i = 0; i < x.length; i++) {
    const v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** ゼロ位相（前向き＋後ろ向き）フィルタ。端は奇対称で折り返して延長する。 */
export function filtfilt(x: number[], c: Biquad): number[] {
  const n = x.length;
  if (n < 4) return x.slice();
  const pad = Math.min(n - 1, 12);
  const ext: number[] = [];
  for (let i = pad; i >= 1; i--) ext.push(2 * x[0] - x[i]);
  for (let i = 0; i < n; i++) ext.push(x[i]);
  for (let i = n - 2; i >= n - 1 - pad; i--) ext.push(2 * x[n - 1] - x[i]);
  let y = filterOnce(ext, c);
  y.reverse();
  y = filterOnce(y, c);
  y.reverse();
  return y.slice(pad, pad + n);
}

/** NaN で区切られた連続区間ごとにローパスをかける */
export function lowpass(values: number[], cutoffHz: number, fs: number): number[] {
  if (!(cutoffHz > 0) || cutoffHz >= 0.45 * fs) return values.slice();
  const c = butterworth2(cutoffHz, fs);
  const out = values.slice();
  let i = 0;
  while (i < values.length) {
    if (!Number.isFinite(values[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < values.length && Number.isFinite(values[j])) j++;
    if (j - i >= 4) {
      const seg = filtfilt(values.slice(i, j), c);
      for (let k = i; k < j; k++) out[k] = seg[k - i];
    }
    i = j;
  }
  return out;
}

export function estimateFps(track: PoseTrack): number {
  if (track.fps > 0) return track.fps;
  const dts = track.frames.slice(1).map((f, i) => f.t - track.frames[i].t);
  const dt = median(dts);
  return dt > 0 ? 1 / dt : 30;
}

export function defaultCutoff(fps: number): number {
  return Math.min(12, 0.4 * fps);
}

export function prepareTrack(track: PoseTrack, opts: SmoothingOptions = {}): PreparedTrack {
  const n = track.frames.length;
  const fps = estimateFps(track);
  const minVis = opts.minVisibility ?? 0.3;
  const maxGap = Math.max(1, Math.round((opts.maxGapSec ?? 0.2) * fps));
  const cutoff = opts.cutoffHz ?? defaultCutoff(fps);
  const width = track.width > 0 ? track.width : 1;
  const height = track.height > 0 ? track.height : 1;

  const detected = track.frames.map((f) => f.landmarks.length >= NUM_LANDMARKS);
  const worldFrames = track.frames.filter((f, i) => detected[i] && f.world && f.world.length >= NUM_LANDMARKS).length;
  const detectedCount = detected.filter(Boolean).length;
  const worldAvailable = detectedCount > 0 && worldFrames / detectedCount >= 0.6;

  const vis: number[][] = track.frames.map((f, i) =>
    detected[i] ? f.landmarks.slice(0, NUM_LANDMARKS).map((p) => (Number.isFinite(p.visibility) ? p.visibility : 0)) : new Array(NUM_LANDMARKS).fill(0),
  );

  const series = (get: (i: number, j: number) => number) => {
    const out: number[][] = [];
    for (let j = 0; j < NUM_LANDMARKS; j++) {
      const raw: number[] = [];
      for (let i = 0; i < n; i++) raw.push(detected[i] && vis[i][j] >= minVis ? get(i, j) : NaN);
      out.push(lowpass(fillGaps(raw, maxGap), cutoff, fps));
    }
    return out; // [joint][frame]
  };

  const ix = series((i, j) => track.frames[i].landmarks[j].x * width);
  const iy = series((i, j) => track.frames[i].landmarks[j].y * height);
  const img: V2[][] = [];
  const missing: boolean[][] = [];
  for (let i = 0; i < n; i++) {
    const row: V2[] = [];
    const miss: boolean[] = [];
    for (let j = 0; j < NUM_LANDMARKS; j++) {
      row.push({ x: ix[j][i], y: iy[j][i] });
      miss.push(!Number.isFinite(ix[j][i]) || !Number.isFinite(iy[j][i]));
    }
    img.push(row);
    missing.push(miss);
  }

  let world: V3[][] | null = null;
  if (worldAvailable) {
    const w = (i: number) => track.frames[i].world;
    const has = (i: number) => !!w(i) && (w(i) as unknown[]).length >= NUM_LANDMARKS;
    const wx = series((i, j) => (has(i) ? w(i)![j].x : NaN));
    const wy = series((i, j) => (has(i) ? w(i)![j].y : NaN));
    const wz = series((i, j) => (has(i) ? w(i)![j].z : NaN));
    world = [];
    for (let i = 0; i < n; i++) {
      const row: V3[] = [];
      for (let j = 0; j < NUM_LANDMARKS; j++) row.push({ x: wx[j][i], y: wy[j][i], z: wz[j][i] });
      world.push(row);
    }
  }

  return {
    n,
    fps,
    t: track.frames.map((f) => f.t),
    width,
    height,
    img,
    world,
    worldAvailable,
    rawImg: track.frames.map((f, i) =>
      Array.from({ length: NUM_LANDMARKS }, (_, j) =>
        detected[i] ? { x: f.landmarks[j].x * width, y: f.landmarks[j].y * height } : { x: NaN, y: NaN },
      ),
    ),
    vis,
    detected,
    missing,
    cutoffHz: cutoff > 0 && cutoff < 0.45 * fps ? cutoff : null,
  };
}

/** 中心差分の微分（端は片側差分）。時刻は実際の t を使う。 */
export function derivative(values: number[], t: number[]): number[] {
  const n = values.length;
  const out = new Array<number>(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? i - 1 : i;
    const b = i < n - 1 ? i + 1 : i;
    if (a === b) continue;
    const dt = t[b] - t[a];
    if (dt > 0) out[i] = (values[b] - values[a]) / dt;
  }
  return out;
}
