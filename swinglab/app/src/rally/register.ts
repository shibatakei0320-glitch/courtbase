/**
 * コマどうしの大域的な動き（カメラの回転とズーム）を、画像の明るさの一致から求める。
 *
 * 手持ちのパン・ゆれ・ズームは、ほぼ「カメラの向きと焦点距離の変化」なので、前のコマ → 今のコマ の対応は
 *   G = K(f·(1+s)) · R(ωx, ωy, ωz) · K(f)⁻¹
 * の 4 つの数で書ける（f は焦点距離の px、主点は画像の中心）。前のコマの勾配の強い点（白線・フェンス・建物の縁など）を
 * 選び、今のコマの対応する点との明るさの差が小さくなるよう、Gauss-Newton（Huber の重み、半分の解像度 → 元の解像度）で解く。
 * 動く人・球は外れとして重みが下がる。コートの白線が人で隠れたり画面の外に出たりしても、背景の動きでコートを追える。
 *
 * 純 TS（WebView にもバンドルする）。
 */
import { mat3Mul, normalizeH } from './geometry';
import type { Homography, RgbaImage } from './types';

/** 明るさの画像（1 段目＝元の解像度、2 段目＝半分） */
export type LumaPyramid = { levels: { w: number; h: number; l: Float32Array }[] };

/** 前のコマの、位置合わせに使う点（段ごと） */
export type RegisterRef = { pyr: LumaPyramid; pts: { xs: Float32Array; ys: Float32Array; v: Float32Array }[] };

export type RegisterResult = {
  /** 前のコマの px → 今のコマの px */
  G: Homography;
  /** 4 つの数（ωx, ωy, ωz ラジアン、s ズーム） */
  params: [number, number, number, number];
  /** 外れでない点の割合（0〜1） */
  inliers: number;
  /** 外れでない点の明るさの差の RMS */
  rms: number;
  ok: boolean;
};

/** 明るさのピラミッド。l0（img の明るさ、ボール検出と共有）があれば作り直さない */
export function lumaPyramid(img: RgbaImage, lum?: Float32Array): LumaPyramid {
  const { width: W, height: H, data } = img;
  let l0 = lum && lum.length === W * H ? lum : null;
  if (!l0) {
    l0 = new Float32Array(W * H);
    for (let i = 0, p = 0; i < l0.length; i++, p += 4) l0[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  const w1 = W >> 1;
  const h1 = H >> 1;
  const l1 = new Float32Array(w1 * h1);
  for (let y = 0; y < h1; y++)
    for (let x = 0; x < w1; x++) {
      const i = 2 * y * W + 2 * x;
      l1[y * w1 + x] = (l0[i] + l0[i + 1] + l0[i + W] + l0[i + W + 1]) * 0.25;
    }
  return { levels: [{ w: W, h: H, l: l0 }, { w: w1, h: h1, l: l1 }] };
}

/** 勾配の強い点を格子で散らして選ぶ（段ごと最大 maxPts 点）。exclude（いちばん細かい段の px の箱。人など動くもの）の中は選ばない */
export function makeRegisterRef(pyr: LumaPyramid, maxPts = 1200, exclude: readonly { x0: number; y0: number; x1: number; y1: number }[] = []): RegisterRef {
  const pts = pyr.levels.map((lv, k) => {
    const { w, h, l } = lv;
    const sc = w / pyr.levels[0].w;
    const inBox = (x: number, y: number) => exclude.some((b) => x >= b.x0 * sc && x <= b.x1 * sc && y >= b.y0 * sc && y <= b.y1 * sc);
    const n = k === 0 ? maxPts : Math.round(maxPts * 0.6);
    const cell = Math.max(3, Math.round(Math.sqrt((w * h) / n)));
    const xs: number[] = [];
    const ys: number[] = [];
    const vs: number[] = [];
    const m = 3;
    for (let cy = m; cy < h - m; cy += cell)
      for (let cx = m; cx < w - m; cx += cell) {
        let best = 0;
        let bx = 0;
        let by = 0;
        for (let y = cy; y < Math.min(h - m, cy + cell); y++)
          for (let x = cx; x < Math.min(w - m, cx + cell); x++) {
            const i = y * w + x;
            const gx = l[i + 1] - l[i - 1];
            const gy = l[i + w] - l[i - w];
            const g = gx * gx + gy * gy;
            if (g > best) {
              best = g;
              bx = x;
              by = y;
            }
          }
        if (best > 64 && !inBox(bx, by)) {
          xs.push(bx);
          ys.push(by);
          vs.push(l[by * w + bx]);
        }
      }
    return { xs: Float32Array.from(xs), ys: Float32Array.from(ys), v: Float32Array.from(vs) };
  });
  return { pyr, pts };
}

function rotation(wx: number, wy: number, wz: number): number[] {
  const cx = Math.cos(wx);
  const sx = Math.sin(wx);
  const cy = Math.cos(wy);
  const sy = Math.sin(wy);
  const cz = Math.cos(wz);
  const sz = Math.sin(wz);
  const Ry = [cy, 0, -sy, 0, 1, 0, sy, 0, cy];
  const Rx = [1, 0, 0, 0, cx, sx, 0, -sx, cx];
  const Rz = [cz, sz, 0, -sz, cz, 0, 0, 0, 1];
  return mat3Mul(Rz, mat3Mul(Rx, Ry));
}

/** 4 つの数から、前のコマの px → 今のコマの px（大きさ W×H、焦点距離 f px） */
export function motionHomography(p: readonly number[], f: number, W: number, H: number): Homography {
  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  const f1 = f * (1 + p[3]);
  const K1 = [f1, 0, cx, 0, f1, cy, 0, 0, 1];
  const K0i = [1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1];
  return normalizeH(mat3Mul(K1, mat3Mul(rotation(p[0], p[1], p[2]), K0i)));
}

function sample(l: Float32Array, w: number, h: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) return NaN;
  const x0 = x | 0;
  const y0 = y | 0;
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * w + x0;
  return (l[i] * (1 - fx) + l[i + 1] * fx) * (1 - fy) + (l[i + w] * (1 - fx) + l[i + w + 1] * fx) * fy;
}

/**
 * 前のコマ（ref）→ 今のコマ（cur）の動きを求める。init は初期値（直前の動きをのばしたもの、無ければ 0）。
 * f は元の解像度での焦点距離（px）。
 */
export function registerFrames(ref: RegisterRef, cur: LumaPyramid, f: number, init: readonly number[] = [0, 0, 0, 0]): RegisterResult {
  const p = [init[0], init[1], init[2], init[3], 0]; // 最後は明るさのずれ
  let inliers = 0;
  let rms = 99;
  for (let lv = cur.levels.length - 1; lv >= 0; lv--) {
    const { w, h, l } = cur.levels[lv];
    const sc = 1 / (1 << lv);
    const fl = f * sc;
    const P = ref.pts[lv];
    const n = P.xs.length;
    if (n < 30) continue;
    let sigma = 12;
    const eps = 1e-4;
    for (let it = 0; it < (lv ? 8 : 6); it++) {
      const G = motionHomography(p, fl, w, h);
      // 各数の微小変化での点の動き（数値微分）
      const Gd = [0, 1, 2, 3].map((j) => {
        const q = p.slice(0, 4);
        q[j] += eps;
        return motionHomography(q, fl, w, h);
      });
      const A = Array.from({ length: 5 }, () => new Array<number>(5).fill(0));
      const b = new Array<number>(5).fill(0);
      const res: number[] = [];
      let sw = 0;
      let sr = 0;
      let cnt = 0;
      const kH = 1.5 * sigma;
      for (let k = 0; k < n; k++) {
        const x = P.xs[k];
        const y = P.ys[k];
        const wq = G[6] * x + G[7] * y + G[8];
        const qx = (G[0] * x + G[1] * y + G[2]) / wq;
        const qy = (G[3] * x + G[4] * y + G[5]) / wq;
        const v = sample(l, w, h, qx, qy);
        if (Number.isNaN(v)) continue;
        const gx = (sample(l, w, h, qx + 1, qy) - sample(l, w, h, qx - 1, qy)) * 0.5;
        const gy = (sample(l, w, h, qx, qy + 1) - sample(l, w, h, qx, qy - 1)) * 0.5;
        if (Number.isNaN(gx) || Number.isNaN(gy)) continue;
        const r = v - P.v[k] - p[4];
        res.push(Math.abs(r));
        const ar = Math.abs(r);
        const wt = ar <= kH ? 1 : kH / ar;
        const J = [0, 0, 0, 0, 1];
        for (let j = 0; j < 4; j++) {
          const H2 = Gd[j];
          const w2 = H2[6] * x + H2[7] * y + H2[8];
          const dx = ((H2[0] * x + H2[1] * y + H2[2]) / w2 - qx) / eps;
          const dy = ((H2[3] * x + H2[4] * y + H2[5]) / w2 - qy) / eps;
          J[j] = gx * dx + gy * dy;
        }
        for (let i = 0; i < 5; i++) {
          b[i] -= wt * J[i] * r;
          for (let j = 0; j < 5; j++) A[i][j] += wt * J[i] * J[j];
        }
        sw += wt;
        sr += wt * r * r;
        cnt++;
      }
      if (cnt < 30) break;
      // 尺度（MAD）
      res.sort((a2, b2) => a2 - b2);
      sigma = Math.max(2, res[res.length >> 1] * 1.4826);
      let tr = 0;
      for (let i = 0; i < 5; i++) tr += A[i][i];
      for (let i = 0; i < 5; i++) A[i][i] += 1e-6 * tr + 1e-9;
      const d = solve5(A, b);
      if (!d) break;
      let mx = 0;
      for (let i = 0; i < 5; i++) {
        p[i] += d[i];
        if (i < 4) mx = Math.max(mx, Math.abs(d[i]));
      }
      rms = Math.sqrt(sr / Math.max(1e-9, sw));
      inliers = res.filter((r) => r <= 2.5 * sigma).length / Math.max(1, n);
      if (mx < 1e-6) break;
    }
  }
  const W = cur.levels[0].w;
  const H = cur.levels[0].h;
  const G = motionHomography(p, f, W, H);
  const ok = inliers >= 0.45 && Number.isFinite(G[0]) && Math.abs(p[3]) < 0.2 && Math.abs(p[0]) < 0.2 && Math.abs(p[1]) < 0.2 && Math.abs(p[2]) < 0.2;
  return { G, params: [p[0], p[1], p[2], p[3]], inliers: Math.round(inliers * 1000) / 1000, rms: Math.round(rms * 100) / 100, ok };
}

function solve5(A: number[][], b: number[]): number[] | null {
  const n = 5;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-15) return null;
    [M[piv], M[c]] = [M[c], M[piv]];
    for (let r = c + 1; r < n; r++) {
      const fct = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= fct * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x.every(Number.isFinite) ? x : null;
}
