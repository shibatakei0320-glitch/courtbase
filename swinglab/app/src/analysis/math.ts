export type V2 = { x: number; y: number };
export type V3 = { x: number; y: number; z: number };

export const RAD = 180 / Math.PI;

export const v2 = (x: number, y: number): V2 => ({ x, y });
export const sub2 = (a: V2, b: V2): V2 => ({ x: a.x - b.x, y: a.y - b.y });
export const add2 = (a: V2, b: V2): V2 => ({ x: a.x + b.x, y: a.y + b.y });
export const mid2 = (a: V2, b: V2): V2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const dot2 = (a: V2, b: V2) => a.x * b.x + a.y * b.y;
export const cross2 = (a: V2, b: V2) => a.x * b.y - a.y * b.x;
export const len2 = (a: V2) => Math.hypot(a.x, a.y);
export const scale2 = (a: V2, s: number): V2 => ({ x: a.x * s, y: a.y * s });
export const norm2 = (a: V2): V2 => {
  const l = len2(a);
  return l > 0 ? { x: a.x / l, y: a.y / l } : { x: NaN, y: NaN };
};

export const sub3 = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const add3 = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const mid3 = (a: V3, b: V3): V3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
export const scale3 = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot3 = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross3 = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len3 = (a: V3) => Math.hypot(a.x, a.y, a.z);
export const norm3 = (a: V3): V3 => {
  const l = len3(a);
  return l > 0 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: NaN, y: NaN, z: NaN };
};

export const isFinite2 = (a: V2 | undefined): a is V2 => !!a && Number.isFinite(a.x) && Number.isFinite(a.y);
export const isFinite3 = (a: V3 | undefined): a is V3 =>
  !!a && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);

/** 2ベクトルのなす角（deg, 0〜180） */
export function angle2(a: V2, b: V2): number {
  const c = dot2(a, b) / (len2(a) * len2(b));
  return Math.acos(Math.max(-1, Math.min(1, c))) * RAD;
}
export function angle3(a: V3, b: V3): number {
  const c = dot3(a, b) / (len3(a) * len3(b));
  return Math.acos(Math.max(-1, Math.min(1, c))) * RAD;
}
/** a→b の符号つき角（deg, -180〜180。画像座標では y 下向きなので正＝時計回り） */
export function signedAngle2(a: V2, b: V2): number {
  return Math.atan2(cross2(a, b), dot2(a, b)) * RAD;
}
/** 関節角（deg）: 点 b を頂点とした a-b-c の角 */
export const jointAngle2 = (a: V2, b: V2, c: V2) => angle2(sub2(a, b), sub2(c, b));
export const jointAngle3 = (a: V3, b: V3, c: V3) => angle3(sub3(a, b), sub3(c, b));

export function wrapDeg(d: number): number {
  let x = d % 360;
  if (x > 180) x -= 360;
  if (x < -180) x += 360;
  return x;
}

export function median(values: number[]): number {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
export function mean(values: number[]): number {
  const v = values.filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
}
export function quantile(values: number[], q: number): number {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const pos = (v.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** 区間 [start, end] の中で最大値の位置（NaN は無視）。見つからなければ -1 */
export function argMax(values: number[], start = 0, end = values.length - 1): number {
  let best = -1;
  let bestV = -Infinity;
  for (let i = Math.max(0, start); i <= Math.min(values.length - 1, end); i++) {
    const v = values[i];
    if (Number.isFinite(v) && v > bestV) {
      bestV = v;
      best = i;
    }
  }
  return best;
}
export function argMin(values: number[], start = 0, end = values.length - 1): number {
  const neg = values.map((v) => -v);
  return argMax(neg, start, end);
}

/** 3点の放物線あてはめでピーク位置を細かく求める（戻り値はコマ番号の小数） */
export function refinePeak(values: number[], i: number): number {
  if (i <= 0 || i >= values.length - 1) return i;
  const a = values[i - 1];
  const b = values[i];
  const c = values[i + 1];
  if (![a, b, c].every(Number.isFinite)) return i;
  const denom = a - 2 * b + c;
  if (denom === 0) return i;
  const off = (0.5 * (a - c)) / denom;
  return i + clamp(off, -0.5, 0.5);
}

/** 符号つきの時系列のアンラップ（deg） */
export function unwrapDeg(values: number[]): number[] {
  const out: number[] = [];
  let offset = 0;
  let prev = NaN;
  for (const v of values) {
    if (!Number.isFinite(v)) {
      out.push(NaN);
      continue;
    }
    if (Number.isFinite(prev)) {
      const d = v + offset - prev;
      if (d > 180) offset -= 360;
      else if (d < -180) offset += 360;
    }
    const u = v + offset;
    out.push(u);
    prev = u;
  }
  return out;
}
