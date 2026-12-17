/**
 * コートの自動検出。
 *
 *   1. 白線らしい画素を抜き出す（明るい・彩度が低い・両隣より明るい＝細い線）
 *   2. Hough 変換で直線の候補を出し、画素に当てはめ直す（横向き＝ベースライン等、縦向き＝サイドライン等に分ける）
 *   3. ITF のコートモデルに「横2本×縦2本」の組み合わせで当てはめ、白線画素との一致で採点（総当たり＋上位を精査）
 *   4. 一番よい当てはめで一致した線を集め直し、線の交点から最小二乗でホモグラフィを求め直す
 *   5. 再投影のずれ・一致した線の数・一致率から confidence を出す
 *
 * 前提：カメラは片側のベースラインの後方・やや高い位置で固定（手前のベースラインが画面の下側）。
 * 手ブレ対策に、数フレームの結果の四隅の中央値をとる（combineCourtSamples）。
 */
import { COURT, DEFAULT_RALLY_CONFIG, type RallyConfig } from './config';
import {
  applyH,
  cameraCenter,
  cameraFromHomography,
  clamp,
  fitLine,
  homographyFromPoints,
  intersect,
  invertH,
  lineDist,
  lineThrough,
  median,
  projectsInFront,
  type Line,
} from './geometry';
import type { CourtCheck, CourtCorners, CourtFailReason, CourtFit, CourtResult, CourtSample, Homography, Pt, RgbaImage } from './types';

// ---------------- コートモデル ----------------
export type ModelLine = {
  id: string;
  /** 'h' はベースライン・サービスライン（x 方向）、'v' はサイドライン・センターサービスライン（y 方向） */
  dir: 'h' | 'v';
  /** h なら y の値、v なら x の値 */
  at: number;
  /** 線分の範囲（h なら x、v なら y） */
  from: number;
  to: number;
};

const HL = COURT.halfLength;
const DW = COURT.doublesHalfWidth;
const SW = COURT.singlesHalfWidth;
const SL = COURT.serviceLineFromNet;

export const COURT_MODEL_LINES: ModelLine[] = [
  { id: 'near_baseline', dir: 'h', at: -HL, from: -DW, to: DW },
  { id: 'near_service', dir: 'h', at: -SL, from: -SW, to: SW },
  { id: 'far_service', dir: 'h', at: SL, from: -SW, to: SW },
  { id: 'far_baseline', dir: 'h', at: HL, from: -DW, to: DW },
  { id: 'left_doubles', dir: 'v', at: -DW, from: -HL, to: HL },
  { id: 'left_singles', dir: 'v', at: -SW, from: -HL, to: HL },
  { id: 'center_service', dir: 'v', at: 0, from: -SL, to: SL },
  { id: 'right_singles', dir: 'v', at: SW, from: -HL, to: HL },
  { id: 'right_doubles', dir: 'v', at: DW, from: -HL, to: HL },
];
const MODEL_H = COURT_MODEL_LINES.filter((l) => l.dir === 'h');
const MODEL_V = COURT_MODEL_LINES.filter((l) => l.dir === 'v');

/** ダブルスの外側の四隅（当てはめの妥当性の確認用） */
const DOUBLES_CORNERS_M: Record<keyof CourtCorners, Pt> = {
  nearLeft: { x: -DW, y: -HL },
  nearRight: { x: DW, y: -HL },
  farLeft: { x: -DW, y: HL },
  farRight: { x: DW, y: HL },
};

/** シングルスコートの四隅（ベースラインとシングルスサイドラインの交点）。四隅タップ・corners の基準（rally-spec.md S23） */
export const COURT_CORNERS_M: Record<keyof CourtCorners, Pt> = {
  nearLeft: { x: -SW, y: -HL },
  nearRight: { x: SW, y: -HL },
  farLeft: { x: -SW, y: HL },
  farRight: { x: SW, y: HL },
};

// ---------------- 1. 白線の画素 ----------------
export type LinePixels = {
  width: number;
  height: number;
  /** 1 = 白線らしい画素 */
  mask: Uint8Array;
  /** mask を tolerance だけ太らせたもの（当てはめの採点用） */
  near: Uint8Array;
  xs: Int32Array;
  ys: Int32Array;
  count: number;
};

export function lumaOf(img: RgbaImage): Float32Array {
  const { width, height, data } = img;
  const out = new Float32Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  return out;
}

export function extractLinePixels(img: RgbaImage, cfg: RallyConfig['court'] = DEFAULT_RALLY_CONFIG.court): LinePixels {
  const { width: W, height: H, data } = img;
  const L = lumaOf(img);
  const mask = new Uint8Array(W * H);
  // 線の太さは場所で違う（手前は太く、奥は細い）ので、いくつかの距離で両隣と比べる
  const base = Math.max(1, Math.round(cfg.lineHalfWidthPx * (W / 960)));
  const taus = [Math.max(1, base >> 1), base, base * 2, base * 4];
  const minL = cfg.minLuma;
  const dC = cfg.minContrast;
  let count = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const l = L[i];
      if (l < minL) continue;
      const p = i * 4;
      const mx = Math.max(data[p], data[p + 1], data[p + 2]);
      const mn = Math.min(data[p], data[p + 1], data[p + 2]);
      if (mx > 0 && (mx - mn) / mx > cfg.maxSaturation) continue;
      let ok = false;
      for (let k = 0; k < taus.length && !ok; k++) {
        const t = taus[k];
        if (x - t >= 0 && x + t < W && l - L[i - t] >= dC && l - L[i + t] >= dC) ok = true;
        else if (y - t >= 0 && y + t < H && l - L[i - t * W] >= dC && l - L[i + t * W] >= dC) ok = true;
      }
      if (ok) {
        mask[i] = 1;
        count++;
      }
    }
  }
  // 芝・砂の明るい粒（日の当たった手前の地面など）は小さな塊になる。白線は長くつながるので、
  // 小さく短い塊が密集している所だけ捨てる（実動画 IMG_4367：粒が「白線」として当てはめの一致率を水増しし、誤ったコートを合格させた）
  const minComp = cfg.minComponentPx > 0 ? Math.max(3, Math.round(cfg.minComponentPx * (W / 960))) : 0;
  if (minComp > 0)
    count -= removeSmallComponents(mask, W, H, minComp, Math.max(4, Math.round(cfg.minComponentSpanPx * (W / 960))), 16 * (W / 960), cfg.speckleDensity);
  const xs = new Int32Array(count);
  const ys = new Int32Array(count);
  for (let i = 0, k = 0; i < mask.length; i++) {
    if (mask[i]) {
      xs[k] = i % W;
      ys[k] = (i / W) | 0;
      k++;
    }
  }
  const tol = Math.max(1, Math.round(cfg.hitTolerancePx * (W / 960)));
  const near = dilate(mask, W, H, tol);
  return { width: W, height: H, mask, near, xs, ys, count };
}

/**
 * 8 近傍でつながった塊のうち、画素数が minPx 未満、または外接矩形の長い辺が minSpan 未満の「小さな塊」を、
 * 小さな塊が密集している所（芝・砂の粒）でだけ消す。消した画素数を返す。
 * 奥の細い線は点線のような小さな塊に切れるが、線に沿って並ぶだけで密集はしないので残る（合成画像の奥の線で確認）。
 */
function removeSmallComponents(mask: Uint8Array, W: number, H: number, minPx: number, minSpan: number, cellPx: number, denseRatio: number): number {
  const seen = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  const comps: number[][] = [];
  const cell = Math.max(4, Math.round(cellPx));
  const GW = Math.ceil(W / cell);
  const GH = Math.ceil(H / cell);
  const density = new Float32Array(GW * GH);
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    let top = 0;
    stack[top++] = s;
    seen[s] = 1;
    const comp: number[] = [];
    let x0 = W;
    let x1 = -1;
    let y0 = H;
    let y1 = -1;
    while (top > 0) {
      const i = stack[--top];
      comp.push(i);
      const x = i % W;
      const y = (i - x) / W;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const j = yy * W + xx;
          if (mask[j] && !seen[j]) {
            seen[j] = 1;
            stack[top++] = j;
          }
        }
      }
    }
    if (comp.length < minPx || Math.max(x1 - x0, y1 - y0) + 1 < minSpan) {
      comps.push(comp);
      for (const i of comp) {
        const x = i % W;
        density[(((i - x) / W / cell) | 0) * GW + ((x / cell) | 0)]++;
      }
    }
  }
  // 周り 3×3 の升目の、小さな塊の画素の割合
  const area = cell * cell * 9;
  let removed = 0;
  for (const comp of comps) {
    const i0 = comp[0];
    const gx = (i0 % W) / cell | 0;
    const gy = ((i0 / W) | 0) / cell | 0;
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = gx + dx;
        const yy = gy + dy;
        if (xx >= 0 && yy >= 0 && xx < GW && yy < GH) sum += density[yy * GW + xx];
      }
    if (sum / area < denseRatio) continue;
    for (const i of comp) mask[i] = 0;
    removed += comp.length;
  }
  return removed;
}

function dilate(mask: Uint8Array, W: number, H: number, r: number): Uint8Array {
  // 横→縦の分離した最大値フィルタ（正方形）
  const tmp = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    // 2 回なめる（左から・右から）
    let last = -1e9;
    for (let x = 0; x < W; x++) {
      if (mask[y * W + x]) last = x;
      if (x - last <= r) tmp[y * W + x] = 1;
    }
    last = 1e9;
    for (let x = W - 1; x >= 0; x--) {
      if (mask[y * W + x]) last = x;
      if (last - x <= r) tmp[y * W + x] = 1;
    }
  }
  const out = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) {
    let last = -1e9;
    for (let y = 0; y < H; y++) {
      if (tmp[y * W + x]) last = y;
      if (y - last <= r) out[y * W + x] = 1;
    }
    last = 1e9;
    for (let y = H - 1; y >= 0; y--) {
      if (tmp[y * W + x]) last = y;
      if (last - y <= r) out[y * W + x] = 1;
    }
  }
  return out;
}

// ---------------- 2. 直線の候補 ----------------
export type DetectedLine = Line & {
  votes: number;
  /** 画像の水平からの角度（度、0〜90） */
  angleDeg: number;
};

const N_THETA = 180;

export function houghLines(px: LinePixels, cfg: RallyConfig['court'] = DEFAULT_RALLY_CONFIG.court, maxLines = 24): DetectedLine[] {
  const { width: W, height: H, xs, ys, count } = px;
  if (count === 0) return [];
  const diag = Math.ceil(Math.hypot(W, H));
  const nRho = diag * 2 + 1;
  const cos = new Float32Array(N_THETA);
  const sin = new Float32Array(N_THETA);
  for (let k = 0; k < N_THETA; k++) {
    const th = (k * Math.PI) / N_THETA;
    cos[k] = Math.cos(th);
    sin[k] = Math.sin(th);
  }
  const acc = new Int32Array(N_THETA * nRho);
  const alive = new Uint8Array(count).fill(1);
  const vote = (j: number, d: number) => {
    const x = xs[j];
    const y = ys[j];
    for (let k = 0; k < N_THETA; k++) {
      const r = Math.round(x * cos[k] + y * sin[k]) + diag;
      acc[k * nRho + r] += d;
    }
  };
  for (let j = 0; j < count; j++) vote(j, 1);
  const minVotes = Math.max(12, Math.round(cfg.minLineVotesRatio * W));
  const lines: DetectedLine[] = [];
  const band = Math.max(2, Math.round(3 * (W / 960)));
  for (let iter = 0; iter < maxLines * 2 && lines.length < maxLines; iter++) {
    let best = -1;
    let bestV = 0;
    for (let i = 0; i < acc.length; i++) {
      if (acc[i] > bestV) {
        bestV = acc[i];
        best = i;
      }
    }
    if (best < 0 || bestV < minVotes) break;
    const k = Math.floor(best / nRho);
    const rho = (best % nRho) - diag;
    let line: Line = { a: cos[k], b: sin[k], c: -rho };
    // 当てはめ直し（近い画素で全最小二乗、2 回）
    for (let rep = 0; rep < 2; rep++) {
      const pts: Pt[] = [];
      const tol = rep === 0 ? band + 1 : band;
      for (let j = 0; j < count; j++) {
        if (!alive[j]) continue;
        if (Math.abs(line.a * xs[j] + line.b * ys[j] + line.c) <= tol) pts.push({ x: xs[j], y: ys[j] });
      }
      const fitted = pts.length >= 6 ? fitLine(pts) : null;
      if (fitted) line = fitted;
    }
    // この直線の画素を投票から外す（太い線の二重検出を防ぐため広めに）
    let removed = 0;
    const removeTol = band * 2.5;
    for (let j = 0; j < count; j++) {
      if (!alive[j]) continue;
      if (Math.abs(line.a * xs[j] + line.b * ys[j] + line.c) <= removeTol) {
        alive[j] = 0;
        vote(j, -1);
        removed++;
      }
    }
    if (removed === 0) {
      acc[best] = 0;
      continue;
    }
    const angleDeg = (Math.atan2(Math.abs(line.a), Math.abs(line.b)) * 180) / Math.PI; // 法線が縦なら 0°（水平な線）
    const merged = lines.find(
      (l) => Math.abs(l.angleDeg - angleDeg) < 2 && Math.abs(l.a * W * 0.5 + l.b * H * 0.5 + l.c - (line.a * W * 0.5 + line.b * H * 0.5 + line.c) * Math.sign(l.a * line.a + l.b * line.b)) < band * 4,
    );
    if (merged) {
      merged.votes += removed;
      continue;
    }
    lines.push({ ...line, votes: removed, angleDeg });
  }
  return lines;
}

// ---------------- 3〜5. モデルの当てはめ ----------------
export type CourtDebug = {
  linePixels: number;
  lines: DetectedLine[];
  hypotheses: number;
  bestScore: number;
};

type Scored = { H: Homography; score: number };

function sampleModel(step: number): { pts: Pt[]; lineIdx: number[] } {
  const pts: Pt[] = [];
  const lineIdx: number[] = [];
  COURT_MODEL_LINES.forEach((l, li) => {
    const n = Math.max(2, Math.round((l.to - l.from) / step) + 1);
    for (let s = 0; s < n; s++) {
      const u = l.from + ((l.to - l.from) * s) / (n - 1);
      pts.push(l.dir === 'h' ? { x: u, y: l.at } : { x: l.at, y: u });
      lineIdx.push(li);
    }
  });
  return { pts, lineIdx };
}
const COARSE = sampleModel(1.0);
const FINE = sampleModel(0.25);

function scoreH(H: Homography, px: LinePixels, samples: { pts: Pt[] }): { hits: number; misses: number } {
  const { width: W, height: Hh, near } = px;
  let hits = 0;
  let misses = 0;
  for (const p of samples.pts) {
    if (!projectsInFront(H, p)) continue;
    const q = applyH(H, p);
    const x = Math.round(q.x);
    const y = Math.round(q.y);
    if (x < 0 || y < 0 || x >= W || y >= Hh) continue;
    if (near[y * W + x]) hits++;
    else misses++;
  }
  return { hits, misses };
}

/** 当てはめが撮影の前提（手前のベースラインが下、左右が反転しない、奥が小さく見える）に合うか */
function plausible(H: Homography, W: number, Hh: number): boolean {
  const c = DOUBLES_CORNERS_M;
  for (const k of Object.keys(c) as (keyof CourtCorners)[]) if (!projectsInFront(H, c[k])) return false;
  const nl = applyH(H, c.nearLeft);
  const nr = applyH(H, c.nearRight);
  const fl = applyH(H, c.farLeft);
  const fr = applyH(H, c.farRight);
  if (!(nr.x > nl.x && fr.x > fl.x)) return false;
  if (!((nl.y + nr.y) / 2 > (fl.y + fr.y) / 2)) return false;
  const nearW = Math.hypot(nr.x - nl.x, nr.y - nl.y);
  const farW = Math.hypot(fr.x - fl.x, fr.y - fl.y);
  if (!(nearW > farW * 1.02)) return false;
  // ベースラインの後ろから撮る前提：手前のベースラインは画面の下半分にあり、画像幅の 30% 以上に写る
  // （これがないと、奥の小さく写った線の束に小さなコートが当てはまってしまう）
  if (!((nl.y + nr.y) / 2 > Hh * 0.5 && nearW > W * 0.3)) return false;
  // 手前半面（ベースライン〜ネット）は画面の高さの 10% 以上に写る（ほぼ真横から見た薄いコートを除く）
  if (!(applyH(H, { x: 0, y: -COURT.halfLength }).y - applyH(H, { x: 0, y: 0 }).y > Hh * 0.1)) return false;
  // 奥のベースラインは画面の中か近くにあるはず。四隅が画像から極端に離れていない
  const span = Math.max(W, Hh) * 6;
  for (const p of [nl, nr, fl, fr]) if (!(Math.abs(p.x - W / 2) < span && Math.abs(p.y - Hh / 2) < span)) return false;
  if (!(fl.y < Hh && fr.y < Hh && (fl.y + fr.y) / 2 > -Hh * 0.2)) return false;
  // 奥のコートの幅は画像幅の 4% 以上
  if (farW < W * 0.04) return false;
  // 写し方から求めたカメラが実際にありうるか（焦点距離・高さ・手前のベースラインの後ろ）。
  // 線の束に偶然合った小さなコートは、矛盾したカメラ（求まらない・地面の下・横から）になる
  const cam = cameraFromHomography(H, W, Hh);
  if (!cam) return false;
  if (!(cam.f > W * 0.3 && cam.f < W * 5)) return false;
  const [cx, cy, cz] = cameraCenter(cam);
  if (!(cz > 0.3 && cz < 25 && cy < -COURT.halfLength + 2 && Math.abs(cx) < 15)) return false;
  return true;
}

/**
 * 手前のベースラインより手前（コートの外）に、長い横線が残っていないか。
 * サービスラインをベースラインと取り違えた当てはめでは、本当のベースラインがここに残る。
 */
/** 直線に沿って白線の画素（上下 1px 以内）が途切れず続くいちばん長い長さ（px、2px までの切れ目は続きとみなす） */
function longestRun(l: DetectedLine, px: LinePixels): number {
  const { width: W, height: Hh, mask } = px;
  if (Math.abs(l.b) < 1e-9) return 0;
  let best = 0;
  let run = 0;
  let gap = 0;
  for (let x = 0; x < W; x++) {
    const y = Math.round(-(l.a * x + l.c) / l.b);
    let hit = false;
    for (let dy = -1; dy <= 1 && !hit; dy++) {
      const yy = y + dy;
      if (yy >= 0 && yy < Hh && mask[yy * W + x]) hit = true;
    }
    if (hit) {
      run += gap + 1;
      gap = 0;
      best = Math.max(best, run);
    } else if (run > 0 && gap < 2) gap++;
    else {
      run = 0;
      gap = 0;
    }
  }
  return best;
}

function unexplainedNearLines(H: Homography, Hinv: Homography, hLines: DetectedLine[], W: number, px?: LinePixels): number {
  if (!hLines.length) return 0;
  const maxVotes = Math.max(...hLines.map((l) => l.votes));
  let n = 0;
  for (const l of hLines) {
    if (l.votes < maxVotes * 0.4 || Math.abs(l.b) < 1e-9) continue;
    const x = (W - 1) / 2;
    const p = applyH(Hinv, { x, y: -(l.a * x + l.c) / l.b });
    // 地平線より上の線（フェンス・建物・ネットの上の背景）は地面に写すとカメラの後ろになる。地面の線ではないので数えない
    // （実動画 IMG_4367：低い位置のカメラで、背景の横線を「手前に残った線」と数えて正しいコートを捨てていた）
    if (!projectsInFront(H, p)) continue;
    if (!(p.y < -COURT.halfLength - 1 && Math.abs(p.x) < COURT.doublesHalfWidth + 6)) continue;
    // 本物の線は画素が長く続く。日の当たった芝の粒の並びも Hough では直線になるが、続かない（実動画 IMG_4367 を WebView で縮小した画像）
    if (px && longestRun(l, px) < W * 0.15) continue;
    n++;
  }
  return n;
}

function modelLinePoint(l: ModelLine, u: number): Pt {
  return l.dir === 'h' ? { x: u, y: l.at } : { x: l.at, y: u };
}

type Refined = {
  H: Homography;
  matched: number;
  /** 線ごとのずれの中央値（入力画像の px） */
  reprojErrorPx: number;
  hitRatio: number;
  visibleLines: number;
};

/** 一番よい仮説から、線ごとに画素を集め直して交点からホモグラフィを求め直す */
function refine(H0: Homography, px: LinePixels, bandPx: number): Refined | null {
  let H = H0;
  let result: Refined | null = null;
  for (let iter = 0; iter < 3; iter++) {
    const fitted: (Line | null)[] = [];
    const errs: number[] = [];
    let visible = 0;
    for (const ml of COURT_MODEL_LINES) {
      // 画面に映っている区間の画素だけを集める
      const seg = visibleSegment(H, ml, px.width, px.height);
      if (!seg) {
        fitted.push(null);
        continue;
      }
      visible++;
      const pl = lineThrough(seg[0], seg[1]);
      const minX = Math.min(seg[0].x, seg[1].x) - bandPx;
      const maxX = Math.max(seg[0].x, seg[1].x) + bandPx;
      const minY = Math.min(seg[0].y, seg[1].y) - bandPx;
      const maxY = Math.max(seg[0].y, seg[1].y) + bandPx;
      const pts: Pt[] = [];
      for (let j = 0; j < px.count; j++) {
        const x = px.xs[j];
        const y = px.ys[j];
        if (x < minX || x > maxX || y < minY || y > maxY) continue;
        if (Math.abs(pl.a * x + pl.b * y + pl.c) <= bandPx) pts.push({ x, y });
      }
      const segLen = Math.hypot(seg[1].x - seg[0].x, seg[1].y - seg[0].y);
      // 線分の長さの 30% 以上に画素があれば「一致」
      if (pts.length < Math.max(8, segLen * 0.3)) {
        fitted.push(null);
        continue;
      }
      const fl = fitLine(pts);
      if (!fl) {
        fitted.push(null);
        continue;
      }
      // 端点での、当てはめた線とモデルの線のずれ
      errs.push((lineDist(fl, seg[0]) + lineDist(fl, seg[1])) / 2);
      fitted.push(fl);
    }
    // ずれが大きい線（別の線・ネットの白帯を拾った）は外す
    const lineErr: number[] = [];
    {
      let e = 0;
      COURT_MODEL_LINES.forEach((ml, i) => {
        if (!fitted[i]) {
          lineErr.push(NaN);
          return;
        }
        lineErr.push(errs[e++]);
      });
      const med = median(errs);
      const lim = Math.max(2 * med, 1.5 * (px.width / 960));
      lineErr.forEach((v, i) => {
        if (Number.isFinite(v) && v > lim) fitted[i] = null;
      });
    }
    const matched = fitted.filter(Boolean).length;
    // 交点の対応
    const src: Pt[] = [];
    const dst: Pt[] = [];
    COURT_MODEL_LINES.forEach((hl, i) => {
      if (hl.dir !== 'h' || !fitted[i]) return;
      COURT_MODEL_LINES.forEach((vl, j) => {
        if (vl.dir !== 'v' || !fitted[j]) return;
        const q = intersect(fitted[i]!, fitted[j]!);
        if (!q) return;
        src.push({ x: vl.at, y: hl.at });
        dst.push(q);
      });
    });
    const hCount = fitted.filter((f, i) => f && COURT_MODEL_LINES[i].dir === 'h').length;
    const vCount = fitted.filter((f, i) => f && COURT_MODEL_LINES[i].dir === 'v').length;
    const fine = scoreH(H, px, FINE);
    const hitRatio = fine.hits / Math.max(1, fine.hits + fine.misses);
    result = { H, matched, reprojErrorPx: errs.length ? median(errs) : 99, hitRatio, visibleLines: visible };
    if (hCount < 2 || vCount < 2 || src.length < 4) break;
    const H2 = homographyFromPoints(src, dst);
    if (!H2 || !plausible(H2, px.width, px.height)) break;
    const s2 = scoreH(H2, px, FINE);
    if (s2.hits - 0.5 * s2.misses < fine.hits - 0.5 * fine.misses - 2) break;
    H = H2;
  }
  return result;
}

/**
 * 基準のコート（H、この画像の px）が、この画像の白線とどれだけ一致するか（0〜1）。
 * 途中の測り直しに使う（研究部§3.3：0.4 を下回る区間はカメラが動いたとみなす）。
 */
export function lineAgreement(img: RgbaImage, H: Homography, config: RallyConfig = DEFAULT_RALLY_CONFIG): number {
  const px = extractLinePixels(img, config.court);
  const s = scoreH(H, px, FINE);
  return s.hits + s.misses > 0 ? s.hits / (s.hits + s.misses) : 0;
}

/** モデルの線分のうち画像に映る部分（端点2つ）。映らなければ null */
function visibleSegment(H: Homography, ml: ModelLine, W: number, Hh: number): [Pt, Pt] | null {
  const N = 40;
  let first: Pt | null = null;
  let last: Pt | null = null;
  for (let s = 0; s <= N; s++) {
    const u = ml.from + ((ml.to - ml.from) * s) / N;
    const p = modelLinePoint(ml, u);
    if (!projectsInFront(H, p)) continue;
    const q = applyH(H, p);
    if (q.x < 0 || q.y < 0 || q.x >= W || q.y >= Hh) continue;
    if (!first) first = q;
    last = q;
  }
  if (!first || !last || Math.hypot(last.x - first.x, last.y - first.y) < 8) return null;
  return [first, last];
}

function linesToSorted(lines: DetectedLine[], W: number, Hh: number, dir: 'h' | 'v'): DetectedLine[] {
  if (dir === 'h') {
    // 画面の下から上へ（モデルの y が増える順）
    const yAt = (l: DetectedLine) => (Math.abs(l.b) > 1e-6 ? -(l.a * (W / 2) + l.c) / l.b : Infinity);
    return [...lines].sort((p, q) => yAt(q) - yAt(p));
  }
  // 画面の左から右へ（下端の行での x）
  const xAt = (l: DetectedLine) => (Math.abs(l.a) > 1e-6 ? -(l.b * Hh * 0.75 + l.c) / l.a : Infinity);
  return [...lines].sort((p, q) => xAt(p) - xAt(q));
}

/**
 * 1 枚の画像からコートを検出する。H は入力画像の画素の座標で返す。
 * 失敗したら fit: null と理由。
 */
export function detectCourt(
  img: RgbaImage,
  config: RallyConfig = DEFAULT_RALLY_CONFIG,
  debug?: (d: CourtDebug) => void,
): CourtResult {
  const cfg = config.court;
  const W = img.width;
  const Hh = img.height;
  const px = extractLinePixels(img, cfg);
  const dbg: CourtDebug = { linePixels: px.count, lines: [], hypotheses: 0, bestScore: 0 };
  const fail = (reason: CourtFailReason): CourtResult => {
    debug?.(dbg);
    return { fit: null, reason };
  };
  if (px.count < W * 0.5) return fail('too_few_line_pixels');
  const lines = houghLines(px, cfg, cfg.maxLinesPerGroup * 2 + 4);
  dbg.lines = lines;
  const byVotes = (a: DetectedLine, b: DetectedLine) => b.votes - a.votes;
  const hLines = linesToSorted(lines.filter((l) => l.angleDeg < 15).sort(byVotes).slice(0, cfg.maxLinesPerGroup), W, Hh, 'h');
  const vLines = linesToSorted(lines.filter((l) => l.angleDeg > 8).sort(byVotes).slice(0, cfg.maxLinesPerGroup), W, Hh, 'v');
  if (hLines.length < 2 || vLines.length < 2) return fail('too_few_lines');

  // 総当たり：画像の横線2本×縦線2本 と モデルの横線2本×縦線2本（順序は保つ）
  const top: Scored[] = [];
  const keep = 12;
  const push = (s: Scored) => {
    if (top.length < keep || s.score > top[top.length - 1].score) {
      top.push(s);
      top.sort((a, b) => b.score - a.score);
      if (top.length > keep) top.pop();
    }
  };
  let hyp = 0;
  for (let h1 = 0; h1 < hLines.length; h1++)
    for (let h2 = h1 + 1; h2 < hLines.length; h2++)
      for (let v1 = 0; v1 < vLines.length; v1++)
        for (let v2 = v1 + 1; v2 < vLines.length; v2++) {
          const pA = intersect(hLines[h1], vLines[v1]);
          const pB = intersect(hLines[h1], vLines[v2]);
          const pC = intersect(hLines[h2], vLines[v1]);
          const pD = intersect(hLines[h2], vLines[v2]);
          if (!pA || !pB || !pC || !pD) continue;
          // 交点が画像から遠すぎる組は捨てる
          const far = Math.max(W, Hh) * 3;
          if ([pA, pB, pC, pD].some((p) => Math.abs(p.x - W / 2) > far || Math.abs(p.y - Hh / 2) > far)) continue;
          if (!(pB.x > pA.x && pD.x > pC.x)) continue;
          for (let m1 = 0; m1 < MODEL_H.length; m1++)
            for (let m2 = m1 + 1; m2 < MODEL_H.length; m2++)
              for (let n1 = 0; n1 < MODEL_V.length; n1++)
                for (let n2 = n1 + 1; n2 < MODEL_V.length; n2++) {
                  const yA = MODEL_H[m1].at;
                  const yB = MODEL_H[m2].at;
                  const xA = MODEL_V[n1].at;
                  const xB = MODEL_V[n2].at;
                  // センターサービスラインとベースラインの交点は実在しないが、直線の交点としては成り立つので試す
                  const H = homographyFromPoints(
                    [
                      { x: xA, y: yA },
                      { x: xB, y: yA },
                      { x: xA, y: yB },
                      { x: xB, y: yB },
                    ],
                    [pA, pB, pC, pD],
                  );
                  hyp++;
                  if (!H || !plausible(H, W, Hh)) continue;
                  const s = scoreH(H, px, COARSE);
                  const score = s.hits - 0.5 * s.misses;
                  if (score > 0) push({ H, score });
                }
        }
  dbg.hypotheses = hyp;
  if (!top.length) return fail('no_model_fit');

  // 上位を精査
  // 手前の太い線（10cm）も中心で当てはめられるよう、画素を集める幅は広めに
  const band = Math.max(3, 5 * (W / 960));
  let best: (Refined & { fine: number }) | null = null;
  for (const cand of top) {
    const r = refine(cand.H, px, band);
    if (!r) continue;
    const s = scoreH(r.H, px, FINE);
    const Hi = invertH(r.H);
    // 手前に長い横線が残る（サービスラインをベースラインと取り違えた）当てはめは採らない
    if (!Hi || unexplainedNearLines(r.H, Hi, hLines, W, px) > 0) continue;
    const fine = s.hits - 0.5 * s.misses + r.matched * 4;
    if (!best || fine > best.fine) best = { ...r, fine };
  }
  dbg.bestScore = best ? best.fine : 0;
  if (!best) return fail('no_model_fit');
  const Hinv = invertH(best.H);
  if (!Hinv) return fail('no_model_fit');
  // 640 幅に換算したずれ
  const err640 = best.reprojErrorPx * (640 / W);
  const cLines = clamp((best.matched - 2) / 5, 0, 1);
  const cErr = 1 / (1 + (err640 / cfg.maxMedianReprojErrorPx) ** 2);
  const confidence = Math.sqrt(cLines) * clamp(best.hitRatio, 0, 1) * (0.5 + cErr);
  debug?.(dbg);
  const fit: CourtFit = {
    H: best.H,
    Hinv,
    confidence: round(clamp(confidence, 0, 1), 3),
    matchedLines: best.matched,
    reprojErrorPx: round(err640, 2),
    lineAgreement: round(best.hitRatio, 3),
    corners: cornersOf(best.H),
    source: 'auto',
  };
  if (best.matched < cfg.minMatchedLines || best.hitRatio < cfg.minLineAgreement || err640 > cfg.maxMedianReprojErrorPx)
    return { fit: null, reason: 'low_confidence', rejected: fit };
  return { fit };
}

function round(v: number, d: number): number {
  const m = 10 ** d;
  return Math.round(v * m) / m;
}

export function cornersOf(H: Homography): CourtCorners {
  return {
    nearLeft: applyH(H, COURT_CORNERS_M.nearLeft),
    nearRight: applyH(H, COURT_CORNERS_M.nearRight),
    farLeft: applyH(H, COURT_CORNERS_M.farLeft),
    farRight: applyH(H, COURT_CORNERS_M.farRight),
  };
}

// ---------------- 四隅から（予備の手動入力） ----------------
/**
 * シングルスコートの四隅（ベースラインとシングルスサイドラインの交点）の画像座標からホモグラフィを作る。
 * 自動検出に失敗したときの予備の手段（rally-spec.md S23）。
 * 四角形が凸でない・手前と奥が逆などは invalid_corners。
 */
export function courtFromCorners(corners: CourtCorners): CourtResult {
  const keys: (keyof CourtCorners)[] = ['nearLeft', 'nearRight', 'farRight', 'farLeft'];
  const pts = keys.map((k) => corners[k]);
  if (pts.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return { fit: null, reason: 'invalid_corners' };
  // 凸性（外積の符号がそろう）
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cr) < 1e-6) return { fit: null, reason: 'invalid_corners' };
    const s = Math.sign(cr);
    if (sign && s !== sign) return { fit: null, reason: 'invalid_corners' };
    sign = s;
  }
  const nearY = (corners.nearLeft.y + corners.nearRight.y) / 2;
  const farY = (corners.farLeft.y + corners.farRight.y) / 2;
  if (!(nearY > farY) || !(corners.nearRight.x > corners.nearLeft.x) || !(corners.farRight.x > corners.farLeft.x))
    return { fit: null, reason: 'invalid_corners' };
  const H = homographyFromPoints(
    keys.map((k) => COURT_CORNERS_M[k]),
    pts,
  );
  const Hinv = H && invertH(H);
  if (!H || !Hinv) return { fit: null, reason: 'invalid_corners' };
  return {
    fit: { H, Hinv, confidence: 1, matchedLines: 0, reprojErrorPx: 0, lineAgreement: 1, corners: cornersOf(H), source: 'manual' },
  };
}

// ---------------- 複数フレームの中央値 ----------------
/**
 * 数フレームの検出結果から（画面に写る交点の位置の中央値で）ホモグラフィを作り直す（手ブレ対策）。
 * 画面に写る線の交点でいちばん他と合うコマを基準にし、そこから maxSpreadPx 以内のコマが半分に満たなければ unstable。
 */
export function combineCourtSamples(
  samples: CourtSample[],
  config: RallyConfig = DEFAULT_RALLY_CONFIG,
  maxSpreadPx = 8,
  size?: { width: number; height: number },
): CourtResult {
  const ok = samples.filter((s) => s.H && s.lineAgreement >= config.court.minLineAgreement);
  if (!ok.length) {
    const reasons = samples.map((s) => s.reason).filter(Boolean) as CourtFailReason[];
    return { fit: null, reason: mostCommon(reasons) ?? 'no_model_fit' };
  }
  // 比べるのは画面に写っている線の交点（画面の外の四隅は少しの違いで大きく動くので使わない）
  const all: Pt[] = [];
  for (const x of [-COURT.doublesHalfWidth, -COURT.singlesHalfWidth, 0, COURT.singlesHalfWidth, COURT.doublesHalfWidth])
    for (const y of [-COURT.halfLength, -COURT.serviceLineFromNet, 0, COURT.serviceLineFromNet, COURT.halfLength]) all.push({ x, y });
  const inView = (H: Homography, p: Pt) => {
    if (!size) return true;
    const q = applyH(H, p);
    const m = 0.05 * size.width;
    return projectsInFront(H, p) && q.x > -m && q.x < size.width + m && q.y > -m && q.y < size.height + m;
  };
  const dist = (A: Homography, B: Homography, pts: Pt[]) =>
    median(pts.map((p) => { const a = applyH(A, p); const b = applyH(B, p); return Math.hypot(a.x - b.x, a.y - b.y); }));
  // いちばん他と合うコマ（medoid）を基準に、そこから maxSpreadPx 以内のコマだけ使う
  let medoid = 0;
  let bestSum = Infinity;
  const ptsOf = ok.map((s) => all.filter((p) => inView(s.H!, p)));
  for (let i = 0; i < ok.length; i++) {
    const pts = ptsOf[i].length >= 4 ? ptsOf[i] : all;
    const sum = ok.reduce((acc, s) => acc + Math.min(dist(ok[i].H!, s.H!, pts), 100), 0);
    if (sum < bestSum) { bestSum = sum; medoid = i; }
  }
  const pts = ptsOf[medoid].length >= 4 ? ptsOf[medoid] : all;
  const inliers = ok.filter((s) => dist(ok[medoid].H!, s.H!, pts) <= maxSpreadPx);
  if (inliers.length < Math.ceil(ok.length / 2)) return { fit: null, reason: 'unstable' };
  // 写っている交点の位置の中央値から作り直す
  const img = pts.map((p) => {
    const qs = inliers.map((s) => applyH(s.H!, p));
    return { x: median(qs.map((q) => q.x)), y: median(qs.map((q) => q.y)) };
  });
  const H = inliers.length === 1 ? ok[medoid].H! : homographyFromPoints(pts, img) ?? ok[medoid].H!;
  const r = courtFromCorners(cornersOf(H));
  if (!r.fit) return r;
  return {
    fit: {
      ...r.fit,
      source: 'auto',
      confidence: round(median(inliers.map((s) => s.confidence)) * (inliers.length >= 2 ? 1 : 0.85), 3),
      matchedLines: Math.round(median(inliers.map((s) => s.matchedLines))),
      reprojErrorPx: round(median(inliers.map((s) => s.reprojErrorPx)), 2),
      lineAgreement: round(median(inliers.map((s) => s.lineAgreement)), 3),
      framesUsed: inliers.length,
    },
  };
}

/**
 * 途中の測り直し（一致率）から、カメラが動いた区間を出す（研究部§3.3：一致率が cameraMovedAgreementBelow 未満）。
 * 区間は前後の測り直しの中間までを含める。
 */
export function cameraMovedRanges(
  checks: CourtCheck[],
  duration: number,
  config: RallyConfig = DEFAULT_RALLY_CONFIG,
): { start: number; end: number; reason: 'camera_moved' }[] {
  const sorted = [...checks].sort((p, q) => p.t - q.t);
  const out: { start: number; end: number; reason: 'camera_moved' }[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].lineAgreement >= config.court.cameraMovedAgreementBelow) continue;
    const start = i > 0 ? (sorted[i - 1].t + sorted[i].t) / 2 : 0;
    const end = i + 1 < sorted.length ? (sorted[i].t + sorted[i + 1].t) / 2 : duration;
    const last = out[out.length - 1];
    if (last && start <= last.end + 1e-6) last.end = end;
    else out.push({ start, end, reason: 'camera_moved' });
  }
  return out;
}

function mostCommon<T>(xs: T[]): T | undefined {
  const m = new Map<T, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  let best: T | undefined;
  let n = 0;
  for (const [k, v] of m) if (v > n) [best, n] = [k, v];
  return best;
}

/** コート座標（m）→ 画像 と 画像 → コート座標 */
export function courtToImage(fit: CourtFit, p: Pt): Pt {
  return applyH(fit.H, p);
}
export function imageToCourt(fit: CourtFit, p: Pt): Pt {
  return applyH(fit.Hinv, p);
}
