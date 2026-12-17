/**
 * ボール候補の検出（RGBA の3フレーム、WebView 内で毎フレーム動かす）。
 *
 *   明るさ：コマ全体の平均の明るさをそろえる（夜間照明のちらつき対策、研究部§2.2-3）
 *   動き　：今のフレームが前後どちらよりも明るくなった画素（前後差分の小さい方）＝そのコマにだけ現れた物。
 *           差分を主、色を従にする（研究部§2.2-2）。
 *   縮小　：差分画像は max-pool で縮める（平均で縮めると奥の 1〜2px のボールが消える、研究部§2.2-1）。
 *           入力は「元の解像度でコートの範囲を切り出した画像」を想定し、座標は解析フレームに直して返す。
 *   色　　：増えた色（差分の RGB）がボールの黄緑らしいか（青の増え方が小さい）。夜間の白っぽい球も弱めに許す。
 *   形　　：面積・細長さ（ブラーの帯は長さ方向を許す）
 *   人物　：骨格の外接矩形の中の候補は弱める
 */
import { DEFAULT_RALLY_CONFIG, type RallyConfig } from './config';
import type { BallCandidate, PersonPose, RgbaImage } from './types';

export type Box = { x0: number; y0: number; x1: number; y1: number };

/** 入力画像の画素 → 解析フレームの座標：analysis = (ox + x * s, oy + y * s) */
export type ToAnalysis = { ox: number; oy: number; s: number };

/** 骨格（正規化座標）から人物の外接矩形（解析フレームの px）を作る */
export function personBoxes(poses: PersonPose[] | undefined, width: number, height: number, pad = 0.15): Box[] {
  if (!poses) return [];
  const out: Box[] = [];
  for (const lm of poses) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of lm) {
      if (p.visibility != null && p.visibility < 0.3) continue;
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    if (!Number.isFinite(x0)) continue;
    const w = x1 - x0;
    const h = y1 - y0;
    out.push({
      x0: (x0 - w * pad) * width,
      y0: (y0 - h * pad * 0.5) * height,
      x1: (x1 + w * pad) * width,
      y1: (y1 + h * pad * 0.2) * height,
    });
  }
  return out;
}

function inBoxes(boxes: Box[], x: number, y: number): boolean {
  for (const b of boxes) if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return true;
  return false;
}

/** 作業用の配列を使い回す（毎フレーム確保しない） */
type Work = {
  n: number;
  gn: number;
  sig: Float32Array;
  gsig: Float32Array;
  label: Int32Array;
  stack: Int32Array;
};
let work: Work | null = null;
function getWork(n: number, gn: number): Work {
  if (!work || work.n !== n || work.gn !== gn) {
    work = { n, gn, sig: new Float32Array(n), gsig: new Float32Array(gn), label: new Int32Array(gn), stack: new Int32Array(gn) };
  }
  return work;
}

/** RGBA → 明るさ（0.299R + 0.587G + 0.114B） */
export function lumaOf(img: RgbaImage, out?: Float32Array): Float32Array {
  const { width: W, height: H, data } = img;
  const n = W * H;
  const l = out && out.length === n ? out : new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) l[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  return l;
}

function meanLumaOf(l: Float32Array): number {
  let s = 0;
  let k = 0;
  for (let i = 0; i < l.length; i += 7) {
    s += l[i];
    k++;
  }
  return k ? s / k : 0;
}

function hueSat(r: number, g: number, b: number): { h: number; s: number } {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = 60 * (((g - b) / d) % 6);
    else if (mx === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: mx > 0 ? d / mx : 0 };
}

/**
 * 検出に使う1コマ。lum は明るさ（無ければ作る）。M は「今のコマの px → このコマの px」の射影（カメラが動いたときの位置合わせ）。
 * null なら同じ位置（固定カメラ）。
 */
export type BallSource = { img: RgbaImage; lum?: Float32Array; M?: number[] | null; yel?: Float32Array };

/**
 * RGBA → 黄色み（(R+G)/2 − B）。黄緑の球は大きく、空・白・青のコートは小さい（負）。
 * 明るい背景（空・白い壁）の前の球は前後のコマより暗く写り、明るさの増加では見つからないため、この増加も手がかりにする。
 */
export function yellownessOf(img: RgbaImage, out?: Float32Array): Float32Array {
  const { width: W, height: H, data } = img;
  const n = W * H;
  const l = out && out.length === n ? out : new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) l[i] = 0.5 * (data[p] + data[p + 1]) - data[p + 2];
  return l;
}

/** 双線形で明るさを読む（外なら NaN） */
function sampleL(l: Float32Array, W: number, H: number, sx: number, sy: number): number {
  if (!(sx >= 0 && sy >= 0 && sx <= W - 1.0001 && sy <= H - 1.0001)) return NaN;
  const x0 = sx | 0;
  const y0 = sy | 0;
  const fx = sx - x0;
  const fy = sy - y0;
  const a = y0 * W + x0;
  return (l[a] * (1 - fx) + l[a + 1] * fx) * (1 - fy) + (l[a + W] * (1 - fx) + l[a + W + 1] * fx) * fy;
}

/** 位置合わせした先の明るさ（M が無ければそのまま） */
function lumAt(src: { l: Float32Array; M: number[] | null }, W: number, H: number, x: number, y: number, i: number): number {
  const M = src.M;
  if (!M) return src.l[i];
  const w = M[6] * x + M[7] * y + M[8];
  return sampleL(src.l, W, H, (M[0] * x + M[1] * y + M[2]) / w, (M[3] * x + M[4] * y + M[5]) / w);
}

/** 位置合わせした先の RGB（最近傍。色の手がかりだけに使う） */
function rgbAt(src: BallSource, x: number, y: number, out: number[]): boolean {
  const { width: W, height: H, data } = src.img;
  let sx = x;
  let sy = y;
  const M = src.M;
  if (M) {
    const w = M[6] * x + M[7] * y + M[8];
    sx = Math.round((M[0] * x + M[1] * y + M[2]) / w);
    sy = Math.round((M[3] * x + M[4] * y + M[5]) / w);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return false;
  }
  const p = (sy * W + sx) * 4;
  out[0] = data[p];
  out[1] = data[p + 1];
  out[2] = data[p + 2];
  return true;
}

export type BallDetectOptions = {
  /** cur に近い時刻の骨格（正規化座標、解析フレーム基準） */
  persons?: PersonPose[];
  config?: RallyConfig;
  maxCandidates?: number;
  /** 差分を max-pool で縮める倍率（既定 config.frames.ballPool） */
  pool?: number;
  /** 入力→解析フレームの換算（既定：そのまま） */
  toAnalysis?: ToAnalysis;
  /** 解析フレームの大きさ（人物の枠の換算に使う。既定：入力の大きさ×s） */
  analysisSize?: { width: number; height: number };
  /** 背景の縁の強さ（入力と同じ大きさ、輝度の勾配）。あれば差分の閾値に edgeTolerancePx × これを足す */
  edgeMap?: Float32Array;
  /** edgeMap に掛ける係数（既定 config.ball.edgeTolerancePx） */
  edgeTolerance?: number;
};

/**
 * prev / cur / next の3フレーム（同じ大きさ）から、cur のボール候補を出す。
 * 座標は解析フレームの px（toAnalysis で換算）。スコアの高い順、最大 maxCandidates 個。
 */
export function detectBallCandidates(prev: RgbaImage, cur: RgbaImage, next: RgbaImage, opts: BallDetectOptions = {}): BallCandidate[] {
  return detectBalls({ cur: { img: cur }, prev: { img: prev }, next: { img: next } }, opts);
}

/**
 * ボール候補（detectBallCandidates の本体）。前後のコマ（prev/next）に加えて、2 コマ離れたコマ（prev2/next2）があれば、
 * 遅い球（1 コマの動きが球の大きさより小さく、前後のコマの球と重なる：バウンドの直前・山の頂上・手前の弱い球）でも
 * 「重なった側だけ 2 コマ離れたコマと比べる」ことで取りこぼさない。
 * 前後のコマはカメラが動いていれば M で位置合わせして読む（明るさだけ双線形。色は候補の画素だけ読む）。
 */
export function detectBalls(
  frames: { cur: BallSource; prev: BallSource; next: BallSource; prev2?: BallSource | null; next2?: BallSource | null },
  opts: BallDetectOptions = {},
): BallCandidate[] {
  const config = opts.config ?? DEFAULT_RALLY_CONFIG;
  const cfg = config.ball;
  const maxCandidates = opts.maxCandidates ?? config.frames.maxCandidatesPerFrame;
  const map = opts.toAnalysis ?? { ox: 0, oy: 0, s: 1 };
  const cur = frames.cur.img;
  const W = cur.width;
  const H = cur.height;
  const n = W * H;
  const pool = Math.max(1, Math.round(opts.pool ?? config.frames.ballPool));
  const GW = Math.ceil(W / pool);
  const GH = Math.ceil(H / pool);
  const w = getWork(n, GW * GH);
  const { sig, gsig, label, stack } = w;
  const lumOf = (s: BallSource) => s.lum ?? (s.lum = lumaOf(s.img));
  const LB = lumOf(frames.cur);
  const mB = cfg.normalizeBrightness ? meanLumaOf(LB) : 0;
  // 黄色みは昼の明るい場面だけ（夜間照明の下では色が当てにならず、照明の色の揺れを拾う）
  const useYel = cfg.yellowGain > 0 && meanLumaOf(LB) >= cfg.yellowMinSceneLuma;
  const yelOf = (s: BallSource) => s.yel ?? (s.yel = yellownessOf(s.img));
  const YB = useYel ? yelOf(frames.cur) : null;
  const yMin = cfg.yellowMinLevel;
  const yGain = cfg.yellowGain;
  type Side = { l: Float32Array; M: number[] | null; g: number; src: BallSource; y: Float32Array | null };
  const side = (s: BallSource | null | undefined): Side | null => {
    if (!s || s.img.width !== W || s.img.height !== H) return null;
    const l = lumOf(s);
    let g = 1;
    if (cfg.normalizeBrightness) {
      const m = meanLumaOf(l);
      g = m > 1 ? mB / m : 1;
    }
    return { l, M: s.M ?? null, g, src: s, y: useYel ? yelOf(s) : null };
  };
  const A = side(frames.prev)!;
  const C = side(frames.next)!;
  const A2 = side(frames.prev2);
  const C2 = side(frames.next2);
  const thr = cfg.diffThreshold;
  // 背景の縁（白線など）は、コマの間の 0.1px 程度のずれでも差分が出る。背景の勾配に比例して閾値を上げる
  const edge = opts.edgeMap && opts.edgeMap.length === n ? opts.edgeMap : null;
  const eps = edge ? (opts.edgeTolerance ?? cfg.edgeTolerancePx) : 0;
  // 1) 「今のコマが前後どちらよりも明るい」量（前後の小さい方）→ max-pool
  gsig.fill(0);
  const MA = A.M;
  const MC = C.M;
  for (let y = 0; y < H; y++) {
    const gy = (y / pool) | 0;
    let ua = 0, va = 0, wa = 1, uc = 0, vc = 0, wc = 1;
    if (MA) {
      ua = MA[1] * y + MA[2];
      va = MA[4] * y + MA[5];
      wa = MA[7] * y + MA[8];
    }
    if (MC) {
      uc = MC[1] * y + MC[2];
      vc = MC[4] * y + MC[5];
      wc = MC[7] * y + MC[8];
    }
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const lb = LB[i];
      let la: number;
      let lc: number;
      let xa = x;
      let ya = y;
      let xc = x;
      let yc = y;
      if (MA) {
        xa = ua / wa;
        ya = va / wa;
        la = sampleL(A.l, W, H, xa, ya);
        ua += MA[0];
        va += MA[3];
        wa += MA[6];
      } else la = A.l[i];
      if (MC) {
        xc = uc / wc;
        yc = vc / wc;
        lc = sampleL(C.l, W, H, xc, yc);
        uc += MC[0];
        vc += MC[3];
        wc += MC[6];
      } else lc = C.l[i];
      sig[i] = 0;
      if (la !== la || lc !== lc) continue; // 前後のコマの外
      const t = edge ? thr + eps * edge[i] : thr;
      let da = lb - A.g * la;
      let dc = lb - C.g * lc;
      let s = 0;
      if (da > t || dc > t) {
        if (da <= t || dc <= t) {
          // 片側だけ：重なった側を 2 コマ離れたコマと比べる
          if (da <= t && A2) {
            const v = lumAt(A2, W, H, x, y, i);
            if (v === v) da = Math.max(da, lb - A2.g * v);
          }
          if (dc <= t && C2) {
            const v = lumAt(C2, W, H, x, y, i);
            if (v === v) dc = Math.max(dc, lb - C2.g * v);
          }
        }
        if (da > t && dc > t) s = da < dc ? da : dc;
      }
      // 黄色みの増加（明るい背景の前の球）：今のコマの画素がはっきり黄色く、前後どちらよりも黄色みが増えた
      if (YB && s === 0 && YB[i] >= yMin) {
        const yb = YB[i];
        const va2 = MA ? sampleL(A.y!, W, H, xa, ya) : A.y![i];
        const vc2 = MC ? sampleL(C.y!, W, H, xc, yc) : C.y![i];
        if (va2 === va2 && vc2 === vc2) {
          let ea = yb - va2;
          let ec = yb - vc2;
          const ty = t / yGain;
          if ((ea > ty) !== (ec > ty)) {
            // 遅い球：重なった側を 2 コマ離れたコマと比べる
            if (ea <= ty && A2?.y) {
              const v = lumAt({ l: A2.y, M: A2.M }, W, H, x, y, i);
              if (v === v) ea = Math.max(ea, yb - v);
            }
            if (ec <= ty && C2?.y) {
              const v = lumAt({ l: C2.y, M: C2.M }, W, H, x, y, i);
              if (v === v) ec = Math.max(ec, yb - v);
            }
          }
          if (ea > ty && ec > ty) s = yGain * (ea < ec ? ea : ec);
        }
      }
      if (s <= 0) continue;
      sig[i] = s;
      const gi = gy * GW + ((x / pool) | 0);
      if (s > gsig[gi]) gsig[gi] = s;
    }
  }
  // 2) 連結成分（縮めた格子の 8 近傍）
  label.fill(0);
  const s2 = map.s * map.s;
  const aW = opts.analysisSize?.width ?? W * map.s;
  const aH = opts.analysisSize?.height ?? H * map.s;
  const scale = aW / 640;
  const minArea = Math.max(1, cfg.minArea * scale * scale);
  const maxArea = Math.max(minArea + 1, cfg.maxArea * scale * scale);
  // ブラーで伸びた球（夜間・速い球）：細い帯なら面積・細長さの上限を広げる
  const streakArea = maxArea * 2.5;
  const streakWidth = 2.5 * scale; // 短い方向の標準偏差（解析フレームの px）
  const boxes = personBoxes(opts.persons, aW, aH, cfg.personBoxPad);
  const out: BallCandidate[] = [];
  let nextLabel = 1;
  const GN = GW * GH;
  const rgbB = [0, 0, 0];
  const rgbA = [0, 0, 0];
  const rgbC = [0, 0, 0];
  const B = cur.data;
  for (let start = 0; start < GN; start++) {
    if (!gsig[start] || label[start]) continue;
    const lab = nextLabel++;
    let sp = 0;
    stack[sp++] = start;
    label[start] = lab;
    let cells = 0;
    let tooBig = false;
    let area = 0;
    let sw = 0;
    let mx = 0;
    let my = 0;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    let cr = 0;
    let cg = 0;
    let cb = 0;
    let nc = 0;
    let peak = 0;
    let peakI = -1;
    while (sp > 0) {
      const gi = stack[--sp];
      cells++;
      const gx = gi % GW;
      const gy = (gi - gx) / GW;
      if (cells * pool * pool * s2 > streakArea * 4) tooBig = true;
      if (!tooBig) {
        const x0 = gx * pool;
        const y0 = gy * pool;
        for (let y = y0; y < Math.min(H, y0 + pool); y++)
          for (let x = x0; x < Math.min(W, x0 + pool); x++) {
            const i = y * W + x;
            const s = sig[i];
            if (!s) continue;
            area++;
            sw += s;
            mx += s * x;
            my += s * y;
            sxx += s * x * x;
            syy += s * y * y;
            sxy += s * x * y;
            if (s > peak) {
              peak = s;
              peakI = i;
            }
            // 増えた色（前後の小さい方、チャンネルごと）。数が多い塊は間引いて読む
            if (area <= 64 || (area & 3) === 0) {
              const p = i * 4;
              rgbB[0] = B[p];
              rgbB[1] = B[p + 1];
              rgbB[2] = B[p + 2];
              if (rgbAt(A.src, x, y, rgbA) && rgbAt(C.src, x, y, rgbC)) {
                cr += Math.min(rgbB[0] - rgbA[0] * A.g, rgbB[0] - rgbC[0] * C.g);
                cg += Math.min(rgbB[1] - rgbA[1] * A.g, rgbB[1] - rgbC[1] * C.g);
                cb += Math.min(rgbB[2] - rgbA[2] * A.g, rgbB[2] - rgbC[2] * C.g);
                nc++;
              }
            }
          }
      }
      for (let dy = -1; dy <= 1; dy++) {
        const yy = gy + dy;
        if (yy < 0 || yy >= GH) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = gx + dx;
          if (xx < 0 || xx >= GW) continue;
          const j = yy * GW + xx;
          if (gsig[j] && !label[j]) {
            label[j] = lab;
            stack[sp++] = j;
          }
        }
      }
    }
    const areaA = area * s2; // 解析フレームでの面積
    if (tooBig || areaA < minArea * 0.5 || areaA > streakArea || sw <= 0 || area === 0) continue;
    const cx = mx / sw;
    const cy = my / sw;
    // 細長さ（重みつき2次モーメントの固有値比）
    const vxx = sxx / sw - cx * cx;
    const vyy = syy / sw - cy * cy;
    const vxy = sxy / sw - cx * cy;
    const tr = vxx + vyy;
    const det = vxx * vyy - vxy * vxy;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc;
    const l2 = Math.max(tr / 2 - disc, 0.08);
    const elong = Math.sqrt(l1 / l2);
    const thin = Math.sqrt(l2) * map.s <= streakWidth;
    const streak = elong >= 3 && thin;
    if (areaA > maxArea && !streak) continue;
    if (area >= 6 && elong > (streak ? cfg.maxElongation * 2 : cfg.maxElongation)) continue;
    // 色：増えた色の平均。黄緑は青の増え方が小さい
    const mr = nc ? cr / nc : 0;
    const mg = nc ? cg / nc : 0;
    const mb = nc ? cb / nc : 0;
    const top = Math.max(mr, mg);
    let color = 0;
    if (top > 0) {
      const blueRatio = mb / top;
      if (blueRatio < 0.55) color = 1;
      else if (blueRatio < 0.85) color = 1 - ((blueRatio - 0.55) / 0.3) * 0.5;
      else if (cfg.allowWhitish && blueRatio < 1.25) color = 0.4;
    }
    // 絶対の色（大きく写った球）：黄緑なら加点、夜間の白っぽい明るい画素も許す
    if (peakI >= 0) {
      const ar = B[peakI * 4];
      const ag = B[peakI * 4 + 1];
      const ab = B[peakI * 4 + 2];
      const hs = hueSat(ar, ag, ab);
      if (hs.h >= cfg.hueMin && hs.h <= cfg.hueMax && hs.s >= cfg.minSaturation) color = Math.max(color, 0.9);
      else if (cfg.allowWhitish && hs.s < 0.3 && 0.299 * ar + 0.587 * ag + 0.114 * ab >= cfg.whitishMinLuma) color = Math.max(color, 0.45);
    }
    // 明るい背景（空・白い壁）の前の球：明るさは下がるが、青が R・G よりずっと大きく減る（黄色みが増える）
    if (YB) {
      const yInc = (mr + mg) / 2 - mb;
      if (yInc >= 25 && yInc >= 0.8 * Math.abs(Math.min(mr, mg))) color = Math.max(color, 0.9);
    }
    if (mg < mr * 0.4) color *= 0.5; // 赤・橙の増加（服など）は弱める
    if (color <= 0) continue;
    const motion = Math.min(1, peak / (thr * 4));
    const sizeScore = areaA <= maxArea * 0.5 ? 1 : areaA <= maxArea ? 0.6 : 0.5;
    const shapeScore = elong <= 3 ? 1 : 0.75;
    const ax = map.ox + cx * map.s;
    const ay = map.oy + cy * map.s;
    let score = color * (0.4 + 0.6 * motion) * sizeScore * shapeScore;
    if (boxes.length && inBoxes(boxes, ax, ay)) score *= cfg.insidePersonWeight;
    out.push({ x: Math.round(ax * 100) / 100, y: Math.round(ay * 100) / 100, area: Math.round(areaA * 10) / 10, score: Math.round(score * 1000) / 1000 });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, maxCandidates);
}

/** 基準のコマから背景の縁の強さ（輝度の勾配、3×3 で最大を取って少し太らせる）を作る */
export function makeEdgeMap(img: RgbaImage): Float32Array {
  const { width: W, height: H, data } = img;
  const n = W * H;
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) L[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  const g = new Float32Array(n);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      g[i] = (Math.abs(L[i + 1] - L[i - 1]) + Math.abs(L[i + W] - L[i - W])) * 0.5;
    }
  const out = new Float32Array(n);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const v = g[yy * W + xx];
          if (v > m) m = v;
        }
      }
      out[y * W + x] = m;
    }
  return out;
}

let rangeWork: { n: number; l: Float32Array; mx: Float32Array; mn: Float32Array } | null = null;

/**
 * カメラが動くとき用の「背景の縁の強さ」：3×3 の明るさの幅（最大−最小）。
 * 位置合わせ（双線形の補間）で細い線の山が低くなるので、勾配ではなく幅で許す（線の中心は勾配が 0 でも幅は大きい）。
 * 数コマ前のコマから作って今のコマへ写して使う（前後のコマから作ると、ゆっくり動く奥の球が自分の閾値を上げてしまう）。
 * ノイズによる幅（画面全体の中央値）は引いておく。
 */
export function rangeMap(img: RgbaImage, out?: Float32Array): Float32Array {
  const { width: W, height: H } = img;
  const n = W * H;
  if (!rangeWork || rangeWork.n !== n) rangeWork = { n, l: new Float32Array(n), mx: new Float32Array(n), mn: new Float32Array(n) };
  const { l, mx, mn } = rangeWork;
  const o = out && out.length === n ? out : new Float32Array(n);
  const d = img.data;
  for (let i = 0, p = 0; i < n; i++, p += 4) l[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      let hi = l[i];
      let lo = hi;
      if (x > 0) {
        const v = l[i - 1];
        if (v > hi) hi = v;
        if (v < lo) lo = v;
      }
      if (x < W - 1) {
        const v = l[i + 1];
        if (v > hi) hi = v;
        if (v < lo) lo = v;
      }
      mx[i] = hi;
      mn[i] = lo;
    }
  }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let hi = mx[i];
      let lo = mn[i];
      if (y > 0) {
        if (mx[i - W] > hi) hi = mx[i - W];
        if (mn[i - W] < lo) lo = mn[i - W];
      }
      if (y < H - 1) {
        if (mx[i + W] > hi) hi = mx[i + W];
        if (mn[i + W] < lo) lo = mn[i + W];
      }
      o[i] = hi - lo;
    }
  // ノイズの分を引く：ほとんどの画素は平らな背景なので、幅の中央値をノイズの幅とみなす
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i += 3) hist[Math.min(255, o[i] | 0)]++;
  let half = Math.ceil(n / 3) / 2;
  let med = 0;
  for (; med < 255 && half > hist[med]; med++) half -= hist[med];
  for (let i = 0; i < n; i++) o[i] = o[i] > med ? o[i] - med : 0;
  return o;
}

/** 値の地図を射影変換で写す（最近傍）。out(p) = src(M p)。外は 0 */
export function warpMap(src: Float32Array, W: number, H: number, M: number[], out?: Float32Array): Float32Array {
  const o = out && out.length === src.length ? out : new Float32Array(src.length);
  for (let y = 0; y < H; y++) {
    let u = M[1] * y + M[2];
    let v = M[4] * y + M[5];
    let w = M[7] * y + M[8];
    for (let x = 0; x < W; x++, u += M[0], v += M[3], w += M[6]) {
      const sx = Math.round(u / w);
      const sy = Math.round(v / w);
      o[y * W + x] = sx >= 0 && sy >= 0 && sx < W && sy < H ? src[sy * W + sx] : 0;
    }
  }
  return o;
}
