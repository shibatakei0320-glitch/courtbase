/**
 * 幾何の道具：射影変換（ホモグラフィ）、直線、ホモグラフィからのカメラの推定、中央値。
 * 依存なしの純 TS（WebView にもバンドルする）。
 */
import type { Homography, Pt } from './types';

// ---------------- 線形代数 ----------------
/** A x = b を部分ピボットつきのガウスの消去法で解く（A は n×n、行優先の配列の配列）。解けなければ null */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    if (p !== c) [M[p], M[c]] = [M[c], M[p]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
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

export function mat3Mul(a: number[], b: number[]): number[] {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return out;
}

export function mat3Inv(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-15) return null;
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d];
  return inv.map((v) => v / det);
}

/** h33 = 1 にそろえる */
export function normalizeH(H: number[]): Homography {
  const s = Math.abs(H[8]) > 1e-12 ? H[8] : 1;
  return H.map((v) => v / s);
}

// ---------------- ホモグラフィ ----------------
export function applyH(H: Homography, p: Pt): Pt {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

/** 点が射影の「前側」にあるか（w > 0）。カメラの後ろの点を投影しないため */
export function projectsInFront(H: Homography, p: Pt): boolean {
  return H[6] * p.x + H[7] * p.y + H[8] > 0;
}

function normalizationOf(pts: Pt[]): number[] {
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;
  let d = 0;
  for (const p of pts) d += Math.hypot(p.x - mx, p.y - my);
  d /= pts.length;
  const s = d > 1e-12 ? Math.SQRT2 / d : 1;
  return [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1];
}

/**
 * 対応点（4点以上）からホモグラフィ（src → dst）を求める。Hartley の正規化つき DLT（h33 = 1 の最小二乗）。
 * 退化（3点が一直線など）なら null。
 */
export function homographyFromPoints(src: Pt[], dst: Pt[]): Homography | null {
  if (src.length < 4 || src.length !== dst.length) return null;
  const Ts = normalizationOf(src);
  const Td = normalizationOf(dst);
  const s = src.map((p) => applyH(Ts, p));
  const d = dst.map((p) => applyH(Td, p));
  // 2N×8 の最小二乗：正規方程式
  const AtA = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const Atb = new Array<number>(8).fill(0);
  const addRow = (row: number[], rhs: number) => {
    for (let i = 0; i < 8; i++) {
      Atb[i] += row[i] * rhs;
      for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j];
    }
  };
  for (let k = 0; k < s.length; k++) {
    const { x, y } = s[k];
    const { x: u, y: v } = d[k];
    addRow([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    addRow([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solveLinear(AtA, Atb);
  if (!h) return null;
  const Hn = [...h, 1];
  const TdInv = mat3Inv(Td);
  if (!TdInv) return null;
  const H = mat3Mul(mat3Mul(TdInv, Hn), Ts);
  if (!H.every(Number.isFinite)) return null;
  return normalizeH(H);
}

export function invertH(H: Homography): Homography | null {
  const inv = mat3Inv(H);
  return inv ? normalizeH(inv) : null;
}

/**
 * 画像の拡大縮小（大きさを s 倍した画像の座標へ）をホモグラフィに掛ける。
 * 画像座標は「画素の番号」（画素 i の中心が i）なので、a = (c + 0.5) s - 0.5。
 */
export function scaleH(H: Homography, s: number): Homography {
  const o = 0.5 * s - 0.5;
  return normalizeH(mat3Mul([s, 0, o, 0, s, o, 0, 0, 1], H));
}

// ---------------- 直線 ----------------
/** 直線 a x + b y + c = 0（a² + b² = 1） */
export type Line = { a: number; b: number; c: number };

export function lineThrough(p: Pt, q: Pt): Line {
  const a = q.y - p.y;
  const b = p.x - q.x;
  const n = Math.hypot(a, b) || 1;
  return { a: a / n, b: b / n, c: -(a * p.x + b * p.y) / n };
}

export function lineDist(l: Line, p: Pt): number {
  return Math.abs(l.a * p.x + l.b * p.y + l.c);
}

export function intersect(l1: Line, l2: Line): Pt | null {
  const det = l1.a * l2.b - l2.a * l1.b;
  if (Math.abs(det) < 1e-9) return null;
  return { x: (l1.b * l2.c - l2.b * l1.c) / det, y: (l2.a * l1.c - l1.a * l2.c) / det };
}

/** 点群に直線を当てはめる（全最小二乗）。重みつき */
export function fitLine(pts: Pt[], w?: number[]): Line | null {
  if (pts.length < 2) return null;
  let sw = 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < pts.length; i++) {
    const wi = w ? w[i] : 1;
    sw += wi;
    mx += wi * pts[i].x;
    my += wi * pts[i].y;
  }
  if (sw <= 0) return null;
  mx /= sw;
  my /= sw;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < pts.length; i++) {
    const wi = w ? w[i] : 1;
    const dx = pts[i].x - mx;
    const dy = pts[i].y - my;
    sxx += wi * dx * dx;
    syy += wi * dy * dy;
    sxy += wi * dx * dy;
  }
  // 最小固有値の固有ベクトルが法線
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy); // 主軸の向き
  const a = -Math.sin(theta);
  const b = Math.cos(theta);
  return { a, b, c: -(a * mx + b * my) };
}

// ---------------- 統計 ----------------
export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// ---------------- カメラ ----------------
/**
 * ピンホールカメラ（正方画素、主点は画像中央）。世界座標はコート座標（m）＋ 高さ z（上が正）。
 * R は世界→カメラの回転（行優先 3×3）、t は並進。カメラ座標は x 右・y 下・z 前。
 */
export type Camera = { f: number; cx: number; cy: number; R: number[]; t: number[] };

export function projectPoint(cam: Camera, X: number, Y: number, Z: number): Pt | null {
  const { R, t } = cam;
  const xc = R[0] * X + R[1] * Y + R[2] * Z + t[0];
  const yc = R[3] * X + R[4] * Y + R[5] * Z + t[1];
  const zc = R[6] * X + R[7] * Y + R[8] * Z + t[2];
  if (zc <= 1e-6) return null;
  return { x: (cam.f * xc) / zc + cam.cx, y: (cam.f * yc) / zc + cam.cy };
}

/** カメラから地面（z = 0）へのホモグラフィ（コート座標 → 画像） */
export function homographyOfCamera(cam: Camera): Homography {
  const { f, cx, cy, R, t } = cam;
  const K = [f, 0, cx, 0, f, cy, 0, 0, 1];
  const M = [R[0], R[1], t[0], R[3], R[4], t[1], R[6], R[7], t[2]];
  return normalizeH(mat3Mul(K, M));
}

/** 位置（コート座標＋高さ）から注視点を見るカメラを作る（合成データ・テスト用） */
export function lookAtCamera(
  eye: [number, number, number],
  target: [number, number, number],
  f: number,
  width: number,
  height: number,
  rollRad = 0,
): Camera {
  const fwd = norm3(sub3(target, eye));
  const up: [number, number, number] = [0, 0, 1];
  let right = norm3(cross3(fwd, up));
  let down = cross3(fwd, right);
  if (rollRad) {
    const c = Math.cos(rollRad);
    const s = Math.sin(rollRad);
    const r2 = add3(scale3(right, c), scale3(down, s));
    const d2 = add3(scale3(right, -s), scale3(down, c));
    right = r2;
    down = d2;
  }
  const R = [...right, ...down, ...fwd];
  const t = [-dot3(right, eye), -dot3(down, eye), -dot3(fwd, eye)];
  return { f, cx: (width - 1) / 2, cy: (height - 1) / 2, R, t };
}

/**
 * ホモグラフィ（コート → 画像）から、主点が画像中央・正方画素と仮定してカメラを復元する（Zhang の方法の簡略版）。
 * 焦点距離が決まらない・カメラが地面より下になるなど不自然なら null。
 */
export function cameraFromHomography(H: Homography, width: number, height: number): Camera | null {
  // 画像座標は画素の番号なので、中央は (W-1)/2
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const T = [1, 0, -cx, 0, 1, -cy, 0, 0, 1];
  const G = mat3Mul(T, H);
  const h1 = [G[0], G[3], G[6]];
  const h2 = [G[1], G[4], G[7]];
  const h3 = [G[2], G[5], G[8]];
  // r1·r2 = 0 と |r1| = |r2| から 1/f² を最小二乗で
  const a1 = h1[0] * h2[0] + h1[1] * h2[1];
  const b1 = h1[2] * h2[2];
  const a2 = h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2;
  const b2 = h1[2] ** 2 - h2[2] ** 2;
  const denom = a1 * a1 + a2 * a2;
  if (denom < 1e-18) return null;
  const u = -(a1 * b1 + a2 * b2) / denom;
  if (!(u > 0)) return null;
  const f = 1 / Math.sqrt(u);
  if (!Number.isFinite(f) || f < width * 0.2 || f > width * 20) return null;
  const kinv = (v: number[]) => [v[0] / f, v[1] / f, v[2]];
  let r1 = kinv(h1);
  let r2 = kinv(h2);
  let tt = kinv(h3);
  const lam = 2 / (Math.hypot(r1[0], r1[1], r1[2]) + Math.hypot(r2[0], r2[1], r2[2]));
  r1 = r1.map((v) => v * lam);
  r2 = r2.map((v) => v * lam);
  tt = tt.map((v) => v * lam);
  if (tt[2] < 0) {
    r1 = r1.map((v) => -v);
    r2 = r2.map((v) => -v);
    tt = tt.map((v) => -v);
  }
  // r1, r2 を直交化
  const n1 = norm3(r1 as [number, number, number]);
  let n2 = sub3(r2 as [number, number, number], scale3(n1, dot3(n1, r2 as [number, number, number])));
  n2 = norm3(n2);
  const n3 = cross3(n1, n2);
  // R の列が r1 r2 r3（世界の x, y, z がカメラでどちらを向くか）
  const R = [n1[0], n2[0], n3[0], n1[1], n2[1], n3[1], n1[2], n2[2], n3[2]];
  const cam: Camera = { f, cx, cy, R, t: tt };
  const C = cameraCenter(cam);
  if (!(C[2] > 0)) return null;
  return cam;
}

/** カメラの位置（世界座標） C = -Rᵀ t */
export function cameraCenter(cam: Camera): [number, number, number] {
  const { R, t } = cam;
  return [
    -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
    -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
    -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]),
  ];
}

/** 画素を通る光線と、高さ z = h の水平面の交点（コート座標）。交わらなければ null */
export function rayToPlane(cam: Camera, p: Pt, h: number): Pt | null {
  const { R } = cam;
  const dc = [(p.x - cam.cx) / cam.f, (p.y - cam.cy) / cam.f, 1];
  const d = [
    R[0] * dc[0] + R[3] * dc[1] + R[6] * dc[2],
    R[1] * dc[0] + R[4] * dc[1] + R[7] * dc[2],
    R[2] * dc[0] + R[5] * dc[1] + R[8] * dc[2],
  ];
  const C = cameraCenter(cam);
  if (Math.abs(d[2]) < 1e-9) return null;
  const s = (h - C[2]) / d[2];
  if (!(s > 0)) return null;
  return { x: C[0] + s * d[0], y: C[1] + s * d[1] };
}

type V3 = [number, number, number];
function sub3(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function add3(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function scale3(a: V3, s: number): V3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function dot3(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross3(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm3(a: V3): V3 {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
}
