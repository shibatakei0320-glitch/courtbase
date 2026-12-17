/**
 * コートの追跡（カメラが動く動画用）。
 *
 * 前のコマのホモグラフィ（予測）でコートのモデル線を画像に写し、線に沿って数 px おきに「線と直角の向き」へ
 * 白線の山（両側より明るい・彩度が低い）を探す。見つかった点がモデル線の上に乗るように、画像の射影変換
 * （8 自由度）をロバストな最小二乗（Huber の重み・LM の減衰）で求め、ホモグラフィを更新する。
 * 探す幅を広→狭の順に 3 回くり返す。farin2003（研究部§3.1「2 コマ目以降は前の変換から予測して微調整」）の考え方。
 *
 * - 線の一部が人で隠れても、残りの線の点で解ける（隠れた所は山が見つからないか、重みが下がる）。
 * - 一致率（見えているモデル線の上で、最後の当てはめから 1.5px 以内に山があった割合）と残差で信頼度を出す。
 * - 横の線（ベースライン・サービスライン）と縦の線（サイドライン等）がそれぞれ 2 本以上合わないと「追えていない」。
 *
 * 純 TS（WebView にもバンドルする）。座標は入力画像の画素（画素 i の中心が i）。
 */
import { COURT, DEFAULT_RALLY_CONFIG, type RallyConfig } from './config';
import { COURT_MODEL_LINES, type ModelLine } from './court';
import { applyH, cameraCenter, cameraFromHomography, invertH, mat3Inv, mat3Mul, normalizeH, projectPoint, projectsInFront, solveLinear } from './geometry';
import type { Homography, Pt, RgbaImage } from './types';

export type CourtTrackResult = {
  /** コート座標 → この画像の px */
  H: Homography;
  /** 追えたか（線の数・一致率・残差の条件を満たす） */
  ok: boolean;
  /** 見えているモデル線の上で白線の山が当てはめの近くにあった割合（0〜1） */
  agreement: number;
  /** 一致した点の残差 RMS（px、640 幅に換算） */
  rmsPx: number;
  /** 一致した横の線・縦の線の数 */
  hLines: number;
  vLines: number;
  /** 調べた点の数 */
  samples: number;
};

export type CourtTrackOptions = {
  /** 最初の探索の幅（px、640 幅に換算）。前のコマからの動きの大きさに合わせる */
  searchPx?: number;
};

type Found = {
  /** 見つかった点（画像 px） */
  x: number;
  y: number;
  /** モデル線の番号 */
  line: number;
};

/** 画像の輝度（双線形）。範囲外は -1 */
function lumAt(img: RgbaImage, x: number, y: number): number {
  const W = img.width;
  const H = img.height;
  if (x < 0 || y < 0 || x > W - 1.001 || y > H - 1.001) return -1;
  const x0 = x | 0;
  const y0 = y | 0;
  const fx = x - x0;
  const fy = y - y0;
  const d = img.data;
  const p = (y0 * W + x0) * 4;
  const q = p + W * 4;
  const l00 = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
  const l10 = 0.299 * d[p + 4] + 0.587 * d[p + 5] + 0.114 * d[p + 6];
  const l01 = 0.299 * d[q] + 0.587 * d[q + 1] + 0.114 * d[q + 2];
  const l11 = 0.299 * d[q + 4] + 0.587 * d[q + 5] + 0.114 * d[q + 6];
  return (l00 * (1 - fx) + l10 * fx) * (1 - fy) + (l01 * (1 - fx) + l11 * fx) * fy;
}

function saturationAt(img: RgbaImage, x: number, y: number): number {
  const xi = Math.min(img.width - 1, Math.max(0, Math.round(x)));
  const yi = Math.min(img.height - 1, Math.max(0, Math.round(y)));
  const p = (yi * img.width + xi) * 4;
  const d = img.data;
  const mx = Math.max(d[p], d[p + 1], d[p + 2]);
  const mn = Math.min(d[p], d[p + 1], d[p + 2]);
  return mx > 0 ? (mx - mn) / mx : 0;
}

/** ネットの白帯の上端の高さ（m）：中央 0.914m、支柱（x = ±6.4m）で 1.07m */
const NET_HALF = 6.4;
const netTop = (x: number) => COURT.netHeightCenter + ((1.07 - COURT.netHeightCenter) * Math.min(1, Math.abs(x) / NET_HALF));

const linePoint = (ml: ModelLine, u: number): Pt => (ml.dir === 'h' ? { x: u, y: ml.at } : { x: ml.at, y: u });

/** モデル線の、画像に（余白 margin を残して）写る範囲のパラメータ u の区間 */
function visibleRange(H: Homography, ml: ModelLine, W: number, Hh: number, margin: number): [number, number] | null {
  const N = 48;
  let first: number | null = null;
  let last: number | null = null;
  for (let s = 0; s <= N; s++) {
    const u = ml.from + ((ml.to - ml.from) * s) / N;
    const P = linePoint(ml, u);
    if (!projectsInFront(H, P)) continue;
    const q = applyH(H, P);
    if (q.x < margin || q.y < margin || q.x > W - 1 - margin || q.y > Hh - 1 - margin) continue;
    if (first == null) first = u;
    last = u;
  }
  if (first == null || last == null || first === last) return null;
  return [first, last];
}

/**
 * 予測 H で写したモデル線に沿って、白線の山を探す。
 * search：線と直角の向きに ±search px。
 */
export function findLinePoints(
  img: RgbaImage,
  H: Homography,
  search: number,
  scale: number,
  cfg: RallyConfig['court'],
): { found: Found[]; perLine: number[] } {
  const W = img.width;
  const Hh = img.height;
  const found: Found[] = [];
  const perLine: number[] = new Array(COURT_MODEL_LINES.length).fill(0);
  const step = Math.max(2, 4 * scale);
  const minC = cfg.minContrast * 0.75;
  const minL = cfg.minLuma * 0.75;
  // ネットの位置を出すためのカメラ（画像の中心が主点。動画の全体を縮めた画像で使う）
  const cam = cameraFromHomography(H, W, Hh);
  const camC = cam ? cameraCenter(cam) : null;
  COURT_MODEL_LINES.forEach((ml, li) => {
    const range = visibleRange(H, ml, W, Hh, search + 4 * scale + 2);
    if (!range) return;
    const pa = applyH(H, linePoint(ml, range[0]));
    const pb = applyH(H, linePoint(ml, range[1]));
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (len < 12 * scale) return;
    const n = Math.min(160, Math.max(4, Math.round(len / step)));
    // 線の太さ（m）：ベースラインは 10cm、ほかは 5cm（ITF の上限。描画・実物とも細ければ山が細くなるだけ）
    const halfM = ml.id.endsWith('baseline') ? 0.05 : 0.025;
    for (let k = 0; k <= n; k++) {
      const u = range[0] + ((range[1] - range[0]) * k) / n;
      const P = linePoint(ml, u);
      const p = applyH(H, P);
      const du = ml.dir === 'h' ? { x: 0.5, y: 0 } : { x: 0, y: 0.5 };
      const pq = applyH(H, { x: P.x + du.x, y: P.y + du.y });
      let dx = pq.x - p.x;
      let dy = pq.y - p.y;
      const dl = Math.hypot(dx, dy);
      if (dl < 1e-6) continue;
      dx /= dl;
      dy /= dl;
      const nx = -dy;
      const ny = dx;
      // 線の幅の半分（px）：モデルで線と直角の向きに halfM 動かしたときの画像の動き（法線方向の成分）
      const pw = applyH(H, ml.dir === 'h' ? { x: P.x, y: P.y + halfM } : { x: P.x + halfM, y: P.y });
      const hw = Math.abs((pw.x - p.x) * nx + (pw.y - p.y) * ny);
      const tau = hw + Math.max(1.5, 1.2 * scale);
      const S = Math.ceil(search);
      let sLo = -S;
      let sHi = S;
      if (cam) {
        // ネットの陰：コートの奥側（y > 0）の点で、カメラからの視線がネットを通るものは使わない
        const C = camC!;
        const sN = C[1] < 0 && P.y > 0.02 ? -C[1] / (P.y - C[1]) : -1;
        const xN = sN > 0 ? C[0] + sN * (P.x - C[0]) : P.x;
        if (sN > 0) {
          const z = C[2] * (1 - sN);
          if (Math.abs(xN) <= NET_HALF && z <= netTop(xN) + 0.03) continue;
        }
        // ネットの白帯が探す範囲に入るなら、白帯の手前で止める（奥のサービスラインと取り違えやすい）
        if (Math.abs(xN) <= NET_HALF) {
          const q1 = projectPoint(cam, xN - 0.5, 0, netTop(xN - 0.5) - 0.03);
          const q2 = projectPoint(cam, xN + 0.5, 0, netTop(xN + 0.5) - 0.03);
          if (q1 && q2) {
            let la = q2.y - q1.y;
            let lb = q1.x - q2.x;
            const ln = Math.hypot(la, lb);
            if (ln > 1e-6) {
              la /= ln;
              lb /= ln;
              const d0 = la * (p.x - q1.x) + lb * (p.y - q1.y);
              const dn = la * nx + lb * ny;
              const gap = tau + 1.5 * scale;
              if (Math.abs(d0) <= gap) continue;
              if (Math.abs(dn) > 0.2) {
                const sx = -d0 / dn; // 探す線と白帯の交わる所
                const g = gap / Math.abs(dn);
                if (Math.abs(sx) <= g + 0.5) continue;
                if (sx > 0) sHi = Math.min(sHi, Math.floor(sx - g));
                else sLo = Math.max(sLo, Math.ceil(sx + g));
              }
            }
          }
        }
      }
      let best = -Infinity;
      let bestS = 0;
      for (let s = sLo; s <= sHi; s++) {
        const cx = p.x + s * nx;
        const cy = p.y + s * ny;
        const l0 = lumAt(img, cx, cy);
        if (l0 < minL) continue;
        const lm = lumAt(img, cx - tau * nx, cy - tau * ny);
        const lp = lumAt(img, cx + tau * nx, cy + tau * ny);
        if (lm < 0 || lp < 0) continue;
        const r = Math.min(l0 - lm, l0 - lp);
        if (r > best) {
          best = r;
          bestS = s;
        }
      }
      if (best < minC) continue;
      const bx = p.x + bestS * nx;
      const by = p.y + bestS * ny;
      if (saturationAt(img, bx, by) > cfg.maxSaturation) continue;
      // 山の中心：両側の地より明るい分の重心。線の内と外で地の色が違う（コートと外側）ことが多いので、
      // 地は線の中心で段になるとして、中心の推定と交互に 3 回。半値で切ると画素に吸い寄せられるので、低めの閾値で
      const bgL = lumAt(img, bx - tau * nx, by - tau * ny);
      const bgR = lumAt(img, bx + tau * nx, by + tau * ny);
      const top = lumAt(img, bx, by);
      const floor = 0.1 * (top - Math.max(bgL, bgR));
      const J = Math.floor(tau * 2) - 1;
      let c = 0;
      for (let rep = 0; rep < 3; rep++) {
        let sw = 0;
        let ss = 0;
        for (let j = -J; j <= J; j++) {
          const o = j * 0.5;
          const f = Math.min(1, Math.max(0, o - c + 0.5));
          const v = lumAt(img, bx + o * nx, by + o * ny) - (bgL + (bgR - bgL) * f) - floor;
          if (v > 0) {
            sw += v;
            ss += v * o;
          }
        }
        if (!(sw > 0)) break;
        c = ss / sw;
      }
      const sc = bestS + c;
      found.push({ x: p.x + sc * nx, y: p.y + sc * ny, line: li });
      perLine[li]++;
    }
  });
  return { found, perLine };
}

/** 画像の直線 a x + b y + c = 0（a²+b²=1）：H で写したモデル線 */
export function imageLineOf(H: Homography, ml: ModelLine): { a: number; b: number; c: number } | null {
  const p = applyH(H, linePoint(ml, ml.from));
  const q = applyH(H, linePoint(ml, ml.to));
  const a = q.y - p.y;
  const b = p.x - q.x;
  const n = Math.hypot(a, b);
  if (n < 1e-9) return null;
  return { a: a / n, b: b / n, c: -(a * p.x + b * p.y) / n };
}

/**
 * 見つかった点が予測の線に乗るような画像の射影変換 B（今の画像 → 予測の画像）を求め、新しい H = B⁻¹ H を返す。
 * 座標は画像の中心・半幅で正規化。Huber の重み、LM の減衰（決まらない向きは予測のまま）。
 */
function solveUpdate(H: Homography, found: Found[], W: number, Hh: number, scale: number): { H: Homography; rms: number } | null {
  const lines = COURT_MODEL_LINES.map((ml) => imageLineOf(H, ml));
  const cx = (W - 1) / 2;
  const cy = (Hh - 1) / 2;
  const S = W / 2;
  // 正規化座標での点と線
  const pts = found.map((f) => ({ x: (f.x - cx) / S, y: (f.y - cy) / S, l: lines[f.line] }));
  const use = pts.filter((p) => p.l) as { x: number; y: number; l: { a: number; b: number; c: number } }[];
  if (use.length < 8) return null;
  const ln = use.map((p) => ({ a: p.l.a, b: p.l.b, c: (p.l.a * cx + p.l.b * cy + p.l.c) / S }));
  const b = [0, 0, 0, 0, 0, 0, 0, 0];
  const resid = (k: number): { r: number; J: number[] } => {
    const { x, y } = use[k];
    const L = ln[k];
    const u = (1 + b[0]) * x + b[1] * y + b[2];
    const v = b[3] * x + (1 + b[4]) * y + b[5];
    const w = b[6] * x + b[7] * y + 1;
    const qx = u / w;
    const qy = v / w;
    const r = L.a * qx + L.b * qy + L.c;
    const g = (L.a * qx + L.b * qy) / w;
    return { r, J: [(L.a * x) / w, (L.a * y) / w, L.a / w, (L.b * x) / w, (L.b * y) / w, L.b / w, -g * x, -g * y] };
  };
  // ロバストの尺度（px → 正規化）：はじめの残差の MAD、下限 0.6px
  const r0 = use.map((_, k) => Math.abs(resid(k).r));
  const sorted = [...r0].sort((p, q) => p - q);
  const mad = sorted[Math.floor(sorted.length / 2)] * 1.4826;
  let sigma = Math.max(mad, (0.6 * scale) / S);
  let rms = 0;
  for (let it = 0; it < 6; it++) {
    const A = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
    const g = new Array<number>(8).fill(0);
    let sr = 0;
    let sw = 0;
    for (let k = 0; k < use.length; k++) {
      const { r, J } = resid(k);
      const ar = Math.abs(r);
      const kH = 1.5 * sigma;
      const w = ar <= kH ? 1 : kH / ar;
      sr += w * r * r;
      sw += w;
      for (let i = 0; i < 8; i++) {
        g[i] += w * J[i] * r;
        for (let j = 0; j < 8; j++) A[i][j] += w * J[i] * J[j];
      }
    }
    rms = Math.sqrt(sr / Math.max(1e-9, sw)) * S;
    let tr = 0;
    for (let i = 0; i < 8; i++) tr += A[i][i];
    const lam = 1e-4 * (tr / 8) + 1e-9;
    for (let i = 0; i < 8; i++) A[i][i] += lam;
    const d = solveLinear(A, g.map((v) => -v));
    if (!d) return null;
    let mx = 0;
    for (let i = 0; i < 8; i++) {
      b[i] += d[i];
      mx = Math.max(mx, Math.abs(d[i]));
    }
    if (mx < 1e-7) break;
    // 尺度を締める（外れが残っていれば重みが下がる）
    const rs = use.map((_, k) => Math.abs(resid(k).r)).sort((p, q) => p - q);
    sigma = Math.max(rs[Math.floor(rs.length / 2)] * 1.4826, (0.6 * scale) / S);
  }
  // B（正規化）→ 画素の B：T⁻¹ Bn T
  const T = [1 / S, 0, -cx / S, 0, 1 / S, -cy / S, 0, 0, 1];
  const Ti = [S, 0, cx, 0, S, cy, 0, 0, 1];
  const Bn = [1 + b[0], b[1], b[2], b[3], 1 + b[4], b[5], b[6], b[7], 1];
  const B = mat3Mul(Ti, mat3Mul(Bn, T));
  const Bi = mat3Inv(B);
  if (!Bi) return null;
  const Hn = normalizeH(mat3Mul(Bi, H));
  if (!Hn.every(Number.isFinite)) return null;
  return { H: Hn, rms };
}

/**
 * 予測のホモグラフィ Hpred（コート → この画像の px）の近くで白線を当て直す。
 * 合わなければ ok: false（H は最後に求まったもの、または予測のまま）。
 */
export function trackCourt(img: RgbaImage, Hpred: Homography, config: RallyConfig = DEFAULT_RALLY_CONFIG, opts: CourtTrackOptions = {}): CourtTrackResult {
  const cfg = config.court;
  const W = img.width;
  const Hh = img.height;
  const scale = W / 640;
  const first = Math.max(4, opts.searchPx ?? 12) * scale;
  const searches = [first, Math.max(3 * scale, first / 3), 2 * scale];
  let H = Hpred;
  let rms = 99;
  for (const search of searches) {
    const { found } = findLinePoints(img, H, search, scale, cfg);
    const upd = solveUpdate(H, found, W, Hh, scale);
    if (!upd) break;
    H = upd.H;
    rms = upd.rms;
  }
  // 最後の当てはめで一致を数える（狭い探索で取り直す）
  const fin = findLinePoints(img, H, 2.5 * scale, scale, cfg);
  let samples = 0;
  const near = new Array<number>(COURT_MODEL_LINES.length).fill(0);
  const total = new Array<number>(COURT_MODEL_LINES.length).fill(0);
  // 見えているモデル線の点の総数（山の有無によらず）
  COURT_MODEL_LINES.forEach((ml, li) => {
    const range = visibleRange(H, ml, W, Hh, 2.5 * scale + 4 * scale + 2);
    if (!range) return;
    const pa = applyH(H, linePoint(ml, range[0]));
    const pb = applyH(H, linePoint(ml, range[1]));
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (len < 12 * scale) return;
    total[li] = Math.min(160, Math.max(4, Math.round(len / Math.max(2, 4 * scale)))) + 1;
    samples += total[li];
  });
  const lines = COURT_MODEL_LINES.map((ml) => imageLineOf(H, ml));
  const tol = 1.5 * scale;
  let sq = 0;
  let nIn = 0;
  for (const f of fin.found) {
    const l = lines[f.line];
    if (!l) continue;
    const d = Math.abs(l.a * f.x + l.b * f.y + l.c);
    if (d <= tol) {
      near[f.line]++;
      sq += d * d;
      nIn++;
    }
  }
  let hLines = 0;
  let vLines = 0;
  COURT_MODEL_LINES.forEach((ml, li) => {
    if (!total[li]) return;
    if (near[li] >= Math.max(5, total[li] * 0.3)) {
      if (ml.dir === 'h') hLines++;
      else vLines++;
    }
  });
  const agreement = samples ? nIn / samples : 0;
  const rmsIn = nIn ? Math.sqrt(sq / nIn) / scale : 99;
  const ok = hLines >= 2 && vLines >= 2 && agreement >= config.court.trackMinAgreement && rmsIn <= 1.2 && rms / scale <= 3;
  return {
    H,
    ok,
    agreement: Math.round(agreement * 1000) / 1000,
    rmsPx: Math.round(rmsIn * 100) / 100,
    hLines,
    vLines,
    samples,
  };
}

/** 画像の点の、H1 と H2 で写したコートの見えている範囲での最大のずれ（px）。動いたかどうかの目安 */
export function homographyDistance(H1: Homography, H2: Homography, W: number, Hh: number): number {
  const Hi = invertH(H1);
  if (!Hi) return Infinity;
  let m = 0;
  for (const fx of [0.1, 0.5, 0.9])
    for (const fy of [0.35, 0.65, 0.95]) {
      const p = { x: fx * (W - 1), y: fy * (Hh - 1) };
      const g = applyH(Hi, p);
      if (!projectsInFront(H2, g) || Math.abs(g.x) > 40 || Math.abs(g.y) > 60) continue;
      const q = applyH(H2, g);
      m = Math.max(m, Math.hypot(q.x - p.x, q.y - p.y));
    }
  return m;
}

/** 画像 → 画像 の射影変換 G = Ha · Hb⁻¹（b の画像の点を a の画像へ） */
export function relativeH(Ha: Homography, Hb: Homography): Homography | null {
  const Hbi = mat3Inv(Hb);
  if (!Hbi) return null;
  return normalizeH(mat3Mul(Ha, Hbi));
}

let lineMask: Uint8Array | null = null;

/**
 * コートの白線とネットの白帯の上（とその両側 1.5px）の画素の値を factor 倍する。
 * カメラが動くときのボール検出で、位置合わせの補間で山が低くなった細い線が差分に残るのを抑える。
 * H はコート → この画像の px（画像の中心が主点）。
 */
export function boostOnCourtLines(map: Float32Array, H: Homography, W: number, Hh: number, factor: number): void {
  if (!lineMask || lineMask.length !== W * Hh) lineMask = new Uint8Array(W * Hh);
  const mask = lineMask;
  mask.fill(0);
  const scale = W / 640;
  const mark = (x: number, y: number, r: number) => {
    const x0 = Math.max(0, Math.floor(x - r));
    const x1 = Math.min(W - 1, Math.ceil(x + r));
    const y0 = Math.max(0, Math.floor(y - r));
    const y1 = Math.min(Hh - 1, Math.ceil(y + r));
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) mask[yy * W + xx] = 1;
  };
  for (const ml of COURT_MODEL_LINES) {
    const range = visibleRange(H, ml, W, Hh, -4);
    if (!range) continue;
    const pa = applyH(H, linePoint(ml, range[0]));
    const pb = applyH(H, linePoint(ml, range[1]));
    const n = Math.min(4000, Math.max(2, Math.ceil(Math.hypot(pb.x - pa.x, pb.y - pa.y) / 0.7)));
    const halfM = ml.id.endsWith('baseline') ? 0.05 : 0.025;
    for (let k = 0; k <= n; k++) {
      const P = linePoint(ml, range[0] + ((range[1] - range[0]) * k) / n);
      const p = applyH(H, P);
      const pw = applyH(H, ml.dir === 'h' ? { x: P.x, y: P.y + halfM } : { x: P.x + halfM, y: P.y });
      mark(p.x, p.y, Math.hypot(pw.x - p.x, pw.y - p.y) + 1.5 * scale);
    }
  }
  const cam = cameraFromHomography(H, W, Hh);
  if (cam) {
    for (let X = -NET_HALF; X <= NET_HALF; X += 0.05) {
      const a = projectPoint(cam, X, 0, netTop(X));
      const b = projectPoint(cam, X, 0, netTop(X) - 0.07);
      if (!a || !b) continue;
      mark((a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(a.x - b.x, a.y - b.y) / 2 + 1.5 * scale);
    }
  }
  for (let i = 0; i < mask.length; i++) if (mask[i]) map[i] *= factor;
}
