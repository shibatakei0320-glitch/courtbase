/**
 * 3D の飛び方（放物線＋空気抵抗の近似）の当てはめ。
 *
 * コートのホモグラフィからカメラを復元し（主点は画像中央・正方画素と仮定）、バウンド点（地面、位置と時刻が分かっている）を
 * 起点にした 3D の軌道を画像の点に当てはめる。未知数は バウンド時の速度 (vx, vy, vz) と水平の減速 (ax, ay) の 5 つで、
 * 射影の式を掛け算でほどくと最小二乗の一次式になる（奥行きで割って画素の誤差に近づける反復つき）。
 *
 * 奥の人の打球は画面ではほとんど折れない（奥行き方向に打ち返すため）。前後のバウンドからの 2 本の 3D 軌道が
 * いちばん近づく時刻を打球の時刻とすることで、画面上の折れが小さくても打球を見つけ、時刻をコマの間まで出す。
 */
import { cameraFromHomography, type Camera } from './geometry';
import type { CourtFit, Pt, TrackPoint } from './types';

const G = 9.81;

/** 起点：バウンド（地面の位置と時刻が分かる）か、位置も未知（free：サーブのトスなど、起点の時刻だけ決める） */
export type Anchor = { t: number; x: number; y: number; free?: boolean };

export type Ballistic3D = {
  anchor: Anchor;
  /** 起点での速度（m/s）と水平の加速度（m/s²） */
  v: [number, number, number];
  a: [number, number];
  /** free のときの起点の位置（m）。バウンドなら (x, y, 0) */
  p0: [number, number, number];
  /** 画像の残差 RMS（px） */
  rms: number;
  n: number;
};

export function positionAt(b: Ballistic3D, t: number): [number, number, number] {
  const s = t - b.anchor.t;
  return [b.p0[0] + b.v[0] * s + 0.5 * b.a[0] * s * s, b.p0[1] + b.v[1] * s + 0.5 * b.a[1] * s * s, b.p0[2] + b.v[2] * s - 0.5 * G * s * s];
}

/** 3×4 の射影行列 P = K [R | t] */
export function projectionMatrix(cam: Camera): number[] {
  const { f, cx, cy, R, t } = cam;
  const P = new Array<number>(12);
  for (let c = 0; c < 3; c++) {
    P[c] = f * R[c] + cx * R[6 + c];
    P[4 + c] = f * R[3 + c] + cy * R[6 + c];
    P[8 + c] = R[6 + c];
  }
  P[3] = f * t[0] + cx * t[2];
  P[7] = f * t[1] + cy * t[2];
  P[11] = t[2];
  return P;
}

export function project(P: number[], X: [number, number, number]): Pt | null {
  const w = P[8] * X[0] + P[9] * X[1] + P[10] * X[2] + P[11];
  if (w <= 1e-6) return null;
  return { x: (P[0] * X[0] + P[1] * X[1] + P[2] * X[2] + P[3]) / w, y: (P[4] * X[0] + P[5] * X[1] + P[6] * X[2] + P[7]) / w };
}

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[p], M[c]] = [M[c], M[p]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let v = M[r][n];
    for (let k = r + 1; k < n; k++) v -= M[r][k] * x[k];
    x[r] = v / M[r][r];
  }
  return x.every(Number.isFinite) ? x : null;
}

/**
 * バウンド点を起点に 3D の軌道を当てはめる。pts はそのバウンドの前（入ってくる球）か後（出ていく球）の点。
 * withDrag=false なら水平の減速を 0 に固定（点が少ないとき）。
 */
export function fitBallistic(P: number[], anchor: Anchor, pts: TrackPoint[], withDrag = true): Ballistic3D | null {
  const free = !!anchor.free;
  // 未知数：(vx, vy, vz, [ax, ay], [x0, y0, z0])
  const nDrag = withDrag && pts.length >= (free ? 8 : 6) ? 2 : 0;
  const m = 3 + nDrag + (free ? 3 : 0);
  if (2 * pts.length < m + 1) return null;
  let weights = pts.map(() => 1);
  let sol: number[] | null = null;
  const jac = (s: number): number[][] => {
    const rows = [
      [s, 0, 0],
      [0, s, 0],
      [0, 0, s],
    ];
    if (nDrag) {
      rows[0].push(0.5 * s * s, 0);
      rows[1].push(0, 0.5 * s * s);
      rows[2].push(0, 0);
    }
    if (free) {
      rows[0].push(1, 0, 0);
      rows[1].push(0, 1, 0);
      rows[2].push(0, 0, 1);
    }
    return rows;
  };
  for (let iter = 0; iter < 3; iter++) {
    const AtA = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const Atb = new Array<number>(m).fill(0);
    pts.forEach((p, i) => {
      const s = p.t - anchor.t;
      const X0 = free ? [0, 0, -0.5 * G * s * s] : [anchor.x, anchor.y, -0.5 * G * s * s];
      const J = jac(s);
      for (const [row, coord] of [
        [0, p.x],
        [1, p.y],
      ] as const) {
        // (P_row - u P_3) · [X;1] = 0
        const q = [P[row * 4] - coord * P[8], P[row * 4 + 1] - coord * P[9], P[row * 4 + 2] - coord * P[10], P[row * 4 + 3] - coord * P[11]];
        const a = new Array<number>(m).fill(0);
        for (let k = 0; k < m; k++) a[k] = q[0] * J[0][k] + q[1] * J[1][k] + q[2] * J[2][k];
        const rhs = -(q[0] * X0[0] + q[1] * X0[1] + q[2] * X0[2] + q[3]);
        const w = weights[i];
        for (let r = 0; r < m; r++) {
          Atb[r] += w * a[r] * rhs;
          for (let c = 0; c < m; c++) AtA[r][c] += w * a[r] * a[c];
        }
      }
    });
    sol = solve(AtA, Atb);
    if (!sol) return null;
    // 奥行きで重みを付け直す（代数の誤差 → 画素の誤差）
    const b = toModel(anchor, sol, nDrag, free);
    weights = pts.map((p) => {
      const X = positionAt(b, p.t);
      const w = P[8] * X[0] + P[9] * X[1] + P[10] * X[2] + P[11];
      return w > 1e-6 ? 1 / (w * w) : 0;
    });
  }
  if (!sol) return null;
  const b = toModel(anchor, sol, nDrag, free);
  let ss = 0;
  let k = 0;
  for (const p of pts) {
    const q = project(P, positionAt(b, p.t));
    if (!q) return null;
    ss += (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    k++;
  }
  const dof = Math.max(1, 2 * k - m);
  return { ...b, rms: Math.sqrt(ss / dof), n: k };
}

function toModel(anchor: Anchor, sol: number[], nDrag: number, free: boolean): Ballistic3D {
  const a: [number, number] = nDrag ? [sol[3], sol[4]] : [0, 0];
  const o = 3 + nDrag;
  const p0: [number, number, number] = free ? [sol[o], sol[o + 1], sol[o + 2]] : [anchor.x, anchor.y, 0];
  return { anchor, v: [sol[0], sol[1], sol[2]], a, p0, rms: 0, n: 0 };
}

export type Hit3D = {
  t: number;
  tSigma: number;
  image: Pt;
  /** 打点の 3D 位置（m、z は高さ） */
  pos: [number, number, number];
  /** 当てはめの残差（px） */
  rms: number;
  /** 打球前後の 3D の速さ（m/s） */
  speedBefore: number;
  speedAfter: number;
};

/**
 * 2 つのバウンド（前 a・後 b、時刻順）の間の打球を探す：a から出ていく軌道と b に入ってくる軌道に点を分け、
 * 残差の合計が最小の分け方を選び、2 本の軌道が最も近づく時刻を打球の時刻とする。
 */
export function hitBetweenBounces(
  P: number[],
  a: Anchor,
  b: Anchor,
  points: TrackPoint[],
  fps: number,
): Hit3D | null {
  const pts = points.filter((p) => !p.interpolated && p.t > a.t + (a.free ? 0 : 0.5 / fps) && p.t < b.t - 0.5 / fps);
  if (pts.length < 8) return null;
  let best: { s: number; cost: number; fa: Ballistic3D; fb: Ballistic3D } | null = null;
  for (let s = 3; s <= pts.length - 3; s++) {
    const fa = fitBallistic(P, a, pts.slice(0, s));
    const fb = fitBallistic(P, b, pts.slice(s));
    if (!fa || !fb) continue;
    const cost = fa.rms * fa.rms * fa.n + fb.rms * fb.rms * fb.n;
    if (!best || cost < best.cost) best = { s, cost, fa, fb };
  }
  if (!best) return null;
  const { fa, fb } = best;
  // 2 本の軌道が最も近づく時刻（打球は「前の軌道の最後の点」と「後の軌道の最初の点」の間にある）
  const tL = pts[best.s - 1].t;
  const tR = pts[best.s].t;
  const lo = tL - 0.5 / fps;
  const hi = tR + 0.5 / fps;
  let t = (tL + tR) / 2;
  let dmin = Infinity;
  for (let i = 0; i <= 200; i++) {
    const tt = lo + ((hi - lo) * i) / 200;
    const A = positionAt(fa, tt);
    const B = positionAt(fb, tt);
    const d = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
    if (d < dmin) {
      dmin = d;
      t = tt;
    }
  }
  const A = positionAt(fa, t);
  const B = positionAt(fb, t);
  const pos: [number, number, number] = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
  const image = project(P, pos);
  if (!image) return null;
  if (pos[2] < -0.3 || pos[2] > 4) return null;
  const vel = (f: Ballistic3D, tt: number) => {
    const s = tt - f.anchor.t;
    return [f.v[0] + f.a[0] * s, f.v[1] + f.a[1] * s, f.v[2] - G * s];
  };
  const va = vel(fa, t);
  const vb = vel(fb, t);
  const rel = Math.hypot(va[0] - vb[0], va[1] - vb[1], va[2] - vb[2]);
  const rms = Math.sqrt(best.cost / Math.max(1, fa.n + fb.n));
  // 時刻の不確かさ：2 本が交わりきらない距離 ÷ 相対速度 ＋ 球が見えなかった間（2 コマを超える欠け）のどこかで打った分（一様分布の σ）＋ 下限
  const gap = Math.max(0, tR - tL - 2 / fps) / Math.sqrt(12);
  const tSigma = Math.sqrt((dmin / Math.max(rel, 1)) ** 2 + gap * gap + (0.15 / fps) ** 2);
  return { t, tSigma, image, pos, rms, speedBefore: Math.hypot(va[0], va[1], va[2]), speedAfter: Math.hypot(vb[0], vb[1], vb[2]) };
}

/** コートから射影行列を作る（カメラが復元できなければ null） */
export function projectionOfCourt(fit: CourtFit, width: number, height: number): number[] | null {
  const cam = cameraFromHomography(fit.H, width, height);
  return cam ? projectionMatrix(cam) : null;
}
