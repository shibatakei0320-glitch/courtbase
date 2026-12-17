/**
 * 手ブレの補正（平行移動だけ、コマの間まで）。
 *
 * 基準のコマ（コート検出の直後の最初のコマ）の、勾配の強い画素（白線の縁など）を選んでおき、各コマが基準から
 * どれだけずれたかを「整数の総当たり → 1/8 px の細かい探索」で求める。三脚・フェンス固定でも風や手で触れた揺れが
 * 0.5px 程度あると、奥の小さい球（1 コマ 0.5〜1px しか動かない）と区別できなくなるため。
 */
import type { Pt, RgbaImage } from '../types';

export type StabRef = { width: number; height: number; xs: Int32Array; ys: Int32Array; vals: Float32Array };

function luma(img: RgbaImage, i: number): number {
  const p = i * 4;
  return 0.299 * img.data[p] + 0.587 * img.data[p + 1] + 0.114 * img.data[p + 2];
}

/** 基準のコマから、勾配の強い画素を最大 maxSamples 個（格子で散らして）選ぶ */
export function makeStabRef(img: RgbaImage, maxSamples = 2500, margin = 6): StabRef {
  const { width: W, height: H } = img;
  const cell = Math.max(4, Math.round(Math.sqrt((W * H) / maxSamples)));
  const xs: number[] = [];
  const ys: number[] = [];
  const vals: number[] = [];
  for (let cy = margin; cy < H - margin; cy += cell)
    for (let cx = margin; cx < W - margin; cx += cell) {
      let best = -1;
      let bx = 0;
      let by = 0;
      for (let y = cy; y < Math.min(H - margin, cy + cell); y++)
        for (let x = cx; x < Math.min(W - margin, cx + cell); x++) {
          const i = y * W + x;
          const gx = luma(img, i + 1) - luma(img, i - 1);
          const gy = luma(img, i + W) - luma(img, i - W);
          const g = gx * gx + gy * gy;
          if (g > best) {
            best = g;
            bx = x;
            by = y;
          }
        }
      if (best > 400) {
        xs.push(bx);
        ys.push(by);
        vals.push(luma(img, by * W + bx));
      }
    }
  return { width: W, height: H, xs: Int32Array.from(xs), ys: Int32Array.from(ys), vals: Float32Array.from(vals) };
}

function sampleLuma(img: RgbaImage, x: number, y: number): number {
  const W = img.width;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * W + x0;
  return (
    luma(img, i) * (1 - fx) * (1 - fy) + luma(img, i + 1) * fx * (1 - fy) + luma(img, i + W) * (1 - fx) * fy + luma(img, i + W + 1) * fx * fy
  );
}

/** img が基準から (dx, dy) ずれている（img(x) ≈ ref(x − d)）とみなし、d を返す。探索は ±maxShift px */
export function estimateShift(ref: StabRef, img: RgbaImage, maxShift = 3): Pt {
  const n = ref.xs.length;
  if (n < 20 || img.width !== ref.width || img.height !== ref.height) return { x: 0, y: 0 };
  const cost = (dx: number, dy: number) => {
    let s = 0;
    for (let k = 0; k < n; k++) {
      const x = ref.xs[k] + dx;
      const y = ref.ys[k] + dy;
      if (x < 1 || y < 1 || x >= img.width - 2 || y >= img.height - 2) continue;
      const d = sampleLuma(img, x, y) - ref.vals[k];
      s += Math.min(d * d, 2500); // 動く物（人・球）の影響を抑える
    }
    return s;
  };
  let bx = 0;
  let by = 0;
  let bc = cost(0, 0);
  for (let dy = -maxShift; dy <= maxShift; dy++)
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      if (!dx && !dy) continue;
      const c = cost(dx, dy);
      if (c < bc) [bc, bx, by] = [c, dx, dy];
    }
  for (const step of [0.25, 0.125]) {
    const cx = bx;
    const cy = by;
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) {
        if (!i && !j) continue;
        const c = cost(cx + i * step, cy + j * step);
        if (c < bc) [bc, bx, by] = [c, cx + i * step, cy + j * step];
      }
  }
  // 放物線で最小の位置をさらに細かく
  const c0 = bc;
  const h = 0.125;
  const cxm = cost(bx - h, by);
  const cxp = cost(bx + h, by);
  const cym = cost(bx, by - h);
  const cyp = cost(bx, by + h);
  const denX = cxm - 2 * c0 + cxp;
  const denY = cym - 2 * c0 + cyp;
  const ox = denX > 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (cxm - cxp)) / denX)) * h : 0;
  const oy = denY > 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (cym - cyp)) / denY)) * h : 0;
  return { x: bx + ox, y: by + oy };
}

/** img を (dx, dy) だけ動かした画像（双線形）。out(x) = img(x − d) */
export function shiftImage(img: RgbaImage, d: Pt, out?: Uint8ClampedArray): RgbaImage {
  const { width: W, height: H, data } = img;
  const o = out && out.length === data.length ? out : new Uint8ClampedArray(data.length);
  const fxi = Math.floor(d.x);
  const fyi = Math.floor(d.y);
  const fx = d.x - fxi;
  const fy = d.y - fyi;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  for (let y = 0; y < H; y++) {
    // 元の画素 (x - d)：x - fxi - fx の間を、(x - fxi - 1) と (x - fxi) で補間
    const sy1 = Math.min(H - 1, Math.max(0, y - fyi));
    const sy0 = Math.min(H - 1, Math.max(0, y - fyi - 1));
    for (let x = 0; x < W; x++) {
      const sx1 = Math.min(W - 1, Math.max(0, x - fxi));
      const sx0 = Math.min(W - 1, Math.max(0, x - fxi - 1));
      const p = (y * W + x) * 4;
      const a = (sy1 * W + sx1) * 4; // 重み (1-fx)(1-fy)
      const b = (sy1 * W + sx0) * 4; // fx(1-fy)
      const c = (sy0 * W + sx1) * 4; // (1-fx)fy
      const e = (sy0 * W + sx0) * 4; // fx fy
      for (let ch = 0; ch < 3; ch++) o[p + ch] = data[a + ch] * w00 + data[b + ch] * w10 + data[c + ch] * w01 + data[e + ch] * w11;
      o[p + 3] = 255;
    }
  }
  return { width: W, height: H, data: o };
}

/**
 * 射影変換で位置合わせした画像（双線形）。out(p) = src(M p)。M は「出力（基準のコマ）の px → src の px」。
 * src の外に出る画素は fallback（ふつうは基準のコマ自身）の値にする（差分が出ないように）。
 */
export function warpImage(src: RgbaImage, M: number[], fallback: RgbaImage, out?: Uint8ClampedArray): RgbaImage {
  const { width: W, height: H, data } = src;
  const fb = fallback.data;
  const o = out && out.length === data.length ? out : new Uint8ClampedArray(data.length);
  const Wm = W - 1.0001;
  const Hm = H - 1.0001;
  for (let y = 0; y < H; y++) {
    let u = M[1] * y + M[2];
    let v = M[4] * y + M[5];
    let w = M[7] * y + M[8];
    for (let x = 0; x < W; x++, u += M[0], v += M[3], w += M[6]) {
      const p = (y * W + x) * 4;
      const sx = u / w;
      const sy = v / w;
      if (!(sx >= 0 && sy >= 0 && sx <= Wm && sy <= Hm)) {
        o[p] = fb[p];
        o[p + 1] = fb[p + 1];
        o[p + 2] = fb[p + 2];
        o[p + 3] = 255;
        continue;
      }
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const a = (y0 * W + x0) * 4;
      const c = a + W * 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      o[p] = data[a] * w00 + data[a + 4] * w10 + data[c] * w01 + data[c + 4] * w11;
      o[p + 1] = data[a + 1] * w00 + data[a + 5] * w10 + data[c + 1] * w01 + data[c + 5] * w11;
      o[p + 2] = data[a + 2] * w00 + data[a + 6] * w10 + data[c + 2] * w01 + data[c + 6] * w11;
      o[p + 3] = 255;
    }
  }
  return { width: W, height: H, data: o };
}
