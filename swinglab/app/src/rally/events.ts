/**
 * 打球とバウンドの検出。
 *
 * 軌跡の「折れ」（前の数点と後の数点で当てはめた速度の差が大きいコマ）を探し、画面の縦方向の変化の向きで分ける。
 *   - 下向きに折れる（Δvy > 0）：奥へ進んでいた球が手前へ戻る ＝ 奥の人の打球
 *   - 上向きに折れる（Δvy < 0）：手前の人の打球、またはバウンド（手前側・奥側とも）
 * 上向きの折れは、奥の人の打球で区切った区間ごとに「手前の人の打球」を1つ選び（手首が近い／折れが一番大きい）、
 * それより前を手前側のバウンド、後を奥側のバウンドとする（球の行き来の順番で決める）。
 * 時刻と位置は、前後の当てはめ直線の交点からコマの間まで求める（研究部§4.3）。
 * ボールの画面位置をそのまま地面に写すのはバウンドだけ（バウンドは地面にあるため。研究部§4.2）。
 */
import { COURT, DEFAULT_RALLY_CONFIG, type RallyConfig } from './config';
import { hitBetweenBounces, projectionOfCourt } from './ballistic';
import { applyH, projectsInFront } from './geometry';
import { assignSides, bodySize, LM, nearestPoseFrame, point, poseBox } from './persons';
import type { BallTrack, BounceEvent, CourtFit, HitEvent, PersonPose, Pt, RallyEvent, RallyFrame, Side, TrackPoint } from './types';

export type EventContext = {
  court: CourtFit | null;
  fps: number;
  width: number;
  height: number;
  config?: RallyConfig;
};

/** x(t), y(t) の多項式（t は tm からの差）。deg 1 か 2 */
type PolyFit = { cx: number[]; cy: number[]; tm: number; rms: number; n: number; t0: number; t1: number };

function solve3(A: number[][], b: number[]): number[] | null {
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
  return x;
}

/** 点が 4 つ以上なら 2 次（重力・遠近の曲がりを吸収）、それ未満は直線 */
function fitPoly(pts: TrackPoint[]): PolyFit | null {
  const n = pts.length;
  if (n < 2) return null;
  const deg = n >= 4 ? 2 : 1;
  const m = deg + 1;
  const tm = pts.reduce((s, p) => s + p.t, 0) / n;
  const A = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  const bx = new Array<number>(m).fill(0);
  const by = new Array<number>(m).fill(0);
  for (const p of pts) {
    const dt = p.t - tm;
    const pw = [1, dt, dt * dt].slice(0, m);
    for (let i = 0; i < m; i++) {
      bx[i] += pw[i] * p.x;
      by[i] += pw[i] * p.y;
      for (let j = 0; j < m; j++) A[i][j] += pw[i] * pw[j];
    }
  }
  const cx = solve3(A, bx);
  const cy = solve3(A, by);
  if (!cx || !cy) return null;
  let ss = 0;
  for (const p of pts) {
    const q = evalPoly({ cx, cy, tm } as PolyFit, p.t);
    ss += (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
  }
  const dof = 2 * (n - m);
  return { cx, cy, tm, rms: dof > 0 ? Math.sqrt(ss / dof) : 0, n, t0: pts[0].t, t1: pts[n - 1].t };
}

function evalPoly(f: Pick<PolyFit, 'cx' | 'cy' | 'tm'>, t: number): Pt {
  const d = t - f.tm;
  return { x: f.cx[0] + f.cx[1] * d + (f.cx[2] ?? 0) * d * d, y: f.cy[0] + f.cy[1] * d + (f.cy[2] ?? 0) * d * d };
}

function velPoly(f: Pick<PolyFit, 'cx' | 'cy' | 'tm'>, t: number): Pt {
  const d = t - f.tm;
  return { x: f.cx[1] + 2 * (f.cx[2] ?? 0) * d, y: f.cy[1] + 2 * (f.cy[2] ?? 0) * d };
}

/** k の前（dir=-1）または後（dir=+1）の、見えた（補間でない）点を n 個（k は含めない） */
function sidePoints(points: (TrackPoint | null)[], k: number, dir: -1 | 1, n: number, maxSpan: number): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let f = k + dir; f >= 0 && f < points.length && Math.abs(f - k) <= maxSpan && out.length < n; f += dir) {
    const p = points[f];
    if (p && !p.interpolated) out.push(p);
  }
  return dir < 0 ? out.reverse() : out;
}

export type Kink = {
  frame: number;
  t: number;
  tSigma: number;
  image: Pt;
  /** 前後の速度（px/s、解析フレーム） */
  vBefore: Pt;
  vAfter: Pt;
  /** 速度の変化の大きさ（px/s、640 幅に換算） */
  kick: number;
  dvy: number;
  /** 当てはめの残差 RMS（px、640 幅に換算） */
  rms: number;
};

/** 折れの候補を全部出す（前後の当てはめの速度の差が極大のコマ） */
export function findKinks(track: BallTrack, ctx: EventContext): Kink[] {
  const config = ctx.config ?? DEFAULT_RALLY_CONFIG;
  // 当てはめの点数は時間の幅をそろえる（30fps で fitPoints 点）
  const n = Math.max(3, Math.round((config.events.fitPoints * ctx.fps) / 30));
  const toN = 640 / ctx.width;
  const pts = track.points;
  const span = n + 4;
  const raw: { k: number; kick: number }[] = [];
  const kickAt = new Float64Array(pts.length);
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    // 欠けたコマ（画面の外・隠れ）の中の折れも探す
    const L = sidePoints(pts, k, -1, n, span);
    const R = sidePoints(pts, k, 1, n, span);
    if (L.length < 2 || R.length < 2) continue;
    if (!p && R[0].frame - L[L.length - 1].frame > span) continue;
    const tk = p ? p.t : L[L.length - 1].t + ((k - L[L.length - 1].frame) * (R[0].t - L[L.length - 1].t)) / (R[0].frame - L[L.length - 1].frame);
    const self = p && !p.interpolated ? [p] : [];
    const fl = fitPoly([...L, ...self]);
    const fr = fitPoly([...self, ...R]);
    if (!fl || !fr) continue;
    const vl = velPoly(fl, tk);
    const vr = velPoly(fr, tk);
    const kick = Math.hypot(vr.x - vl.x, vr.y - vl.y) * toN;
    kickAt[k] = kick;
    raw.push({ k, kick });
  }
  const minKick = config.events.minBounceKickPxPerSec;
  const out: Kink[] = [];
  // 長い欠けの中の折れ：欠けの前後それぞれの放物線が欠けの中で交わるなら、そこを折れとする（奥のバウンドは小さく見えにくい）
  const maxSpanF = Math.round(config.events.gapKinkMaxSec * ctx.fps);
  let prevF = -1;
  for (let f = 0; f < pts.length; f++) {
    const p = pts[f];
    if (!p || p.interpolated) continue;
    if (prevF >= 0 && f - prevF > span && f - prevF <= maxSpanF) {
      const g = gapKink(pts, prevF, f, n, ctx.fps);
      if (g && g.kick * toN >= minKick && g.miss * toN <= 1.5 + 2 * g.rms * toN) {
        raw.push({ k: g.frame, kick: g.kick * toN });
        kickAt[g.frame] = Math.max(kickAt[g.frame], g.kick * toN);
      }
    }
    prevF = f;
  }
  for (const { k, kick } of raw) {
    if (kick < minKick) continue;
    let isMax = true;
    for (let j = Math.max(0, k - 3); j <= Math.min(pts.length - 1, k + 3); j++) {
      if (j !== k && (kickAt[j] > kick || (kickAt[j] === kick && j < k))) isMax = false;
    }
    if (!isMax) continue;
    let r = refineKink(pts, k, n, span, ctx.fps);
    if (!pts[k]) {
      // 欠けの中の折れ：前後の見えた点までが遠いときは、探す幅を欠けの長さまで広げる
      const wide = refineKink(pts, k, n, span + maxSpanF, ctx.fps);
      if (wide && (!r || wide.tSigma < r.tSigma * 0.9 || sidePoints(pts, k, -1, 3, span).length < 2)) r = wide;
    }
    if (!r) continue;
    // 下向きの折れ（奥の打球の候補）で、前後を 1 本の放物線で表せる（重力だけで曲がった山の頂上など）なら折れではない。
    // 上向きの折れ（バウンド・手前の打球）には使わない：奥のバウンドは画面では小さく折れるだけで、放物線でも表せてしまう
    if (r.vAfter.y > r.vBefore.y && smoothThrough(pts, k, n, span + (pts[k] ? 0 : maxSpanF), r.rms)) continue;
    const kick2 = Math.hypot(r.vAfter.x - r.vBefore.x, r.vAfter.y - r.vBefore.y) * toN;
    out.push({ ...r, frame: k, kick: Math.max(kick, kick2), rms: r.rms * toN, dvy: (r.vAfter.y - r.vBefore.y) * toN });
  }
  return out;
}

/** k の前後の点（各 n+1 点）が 1 本の 2 次曲線でよく表せるか（残差が小さい、または前後に分けても大して良くならない） */
function smoothThrough(pts: (TrackPoint | null)[], k: number, n: number, span: number, pieceRms: number): boolean {
  const p = pts[k];
  const all = [...sidePoints(pts, k, -1, n + 1, span), ...(p && !p.interpolated ? [p] : []), ...sidePoints(pts, k, 1, n + 1, span)];
  if (all.length < 6) return false;
  const f = fitPoly(all);
  if (!f) return false;
  return f.rms < 0.6 || f.rms < 1.3 * pieceRms + 0.2;
}

/** 欠け（frame a〜b の間に見えた点がない）の前後の当てはめが交わるコマと、速度の差・交わりの近さ（px、解析フレーム） */
function gapKink(pts: (TrackPoint | null)[], a: number, b: number, n: number, fps: number): { frame: number; kick: number; miss: number; rms: number } | null {
  const L = sidePoints(pts, a + 1, -1, n + 1, n + 8);
  const R = sidePoints(pts, b - 1, 1, n + 1, n + 8);
  if (L.length < 3 || R.length < 3) return null;
  const fl = fitPoly(L);
  const fr = fitPoly(R);
  if (!fl || !fr) return null;
  let bestT = 0;
  let bestD = Infinity;
  const t0 = fl.t1;
  const t1 = fr.t0;
  for (let i = 0; i <= 40; i++) {
    const t = t0 + ((t1 - t0) * i) / 40;
    const p = evalPoly(fl, t);
    const q = evalPoly(fr, t);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) {
      bestD = d;
      bestT = t;
    }
  }
  const vl = velPoly(fl, bestT);
  const vr = velPoly(fr, bestT);
  const frame = Math.min(b - 1, Math.max(a + 1, a + Math.round((bestT - pts[a]!.t) * fps)));
  return { frame, kick: Math.hypot(vr.x - vl.x, vr.y - vl.y), miss: bestD, rms: Math.sqrt((fl.rms * fl.rms + fr.rms * fr.rms) / 2) };
}

/** 前後の当てはめ曲線がいちばん近づく時刻と位置。k の点は前・後どちらに入れるかを残差の小さい方で決める */
function refineKink(
  pts: (TrackPoint | null)[],
  k: number,
  n: number,
  span: number,
  fps: number,
): { t: number; tSigma: number; image: Pt; vBefore: Pt; vAfter: Pt; rms: number } | null {
  const L = sidePoints(pts, k, -1, n + 1, span);
  const R = sidePoints(pts, k, 1, n + 1, span);
  const p = pts[k];
  const options: [TrackPoint[], TrackPoint[]][] = !p || p.interpolated
    ? [[L, R]]
    : [
        [[...L, p], R],
        [L, [p, ...R]],
      ];
  let best: { fl: PolyFit; fr: PolyFit; cost: number } | null = null;
  for (const [a, b] of options) {
    if (a.length < 2 || b.length < 2) continue;
    const fl = fitPoly(a.slice(-(n + 1)));
    const fr = fitPoly(b.slice(0, n + 1));
    if (!fl || !fr) continue;
    const cost = fl.rms * fl.rms * fl.n + fr.rms * fr.rms * fr.n;
    if (!best || cost < best.cost) best = { fl, fr, cost };
  }
  if (!best) return null;
  const { fl, fr } = best;
  // 2 つの曲線の距離が最小になる時刻（前の最後の点〜後の最初の点の間を細かく探す）
  const lo = Math.min(fl.t1, fr.t0);
  const hi = Math.max(fl.t1, fr.t0);
  let t = (lo + hi) / 2;
  let bestD = Infinity;
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const tt = lo + ((hi - lo) * i) / steps;
    const a = evalPoly(fl, tt);
    const b = evalPoly(fr, tt);
    const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    if (d < bestD) {
      bestD = d;
      t = tt;
    }
  }
  const a = evalPoly(fl, t);
  const b = evalPoly(fr, t);
  const image = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const vBefore = velPoly(fl, t);
  const vAfter = velPoly(fr, t);
  const rms = Math.sqrt((fl.rms * fl.rms + fr.rms * fr.rms) / 2);
  const dv = Math.hypot(vAfter.x - vBefore.x, vAfter.y - vBefore.y);
  // 時刻の不確かさ：当てはめの残差÷速度の差（交点のずれ）＋ 曲線の近さの残り ＋ 下限（モデルの誤差）
  const miss = Math.sqrt(bestD) / Math.max(dv, 1e-6);
  // 球が見えなかった間（2 コマを超える欠け）：前後の放物線を欠けの中へ延ばした分だけ位置の誤差が増える
  // （当てはめの点の時間の幅に対する、延ばした時間の比の 2 乗で増やす）。交わりが悪ければ一様分布の σ
  const gapLen = Math.max(0, hi - lo - 2 / fps);
  let gap = gapLen / Math.sqrt(12);
  if (gapLen > 0) {
    const spanL = Math.max(1 / fps, fl.t1 - fl.t0);
    const spanR = Math.max(1 / fps, fr.t1 - fr.t0);
    const ext = rms * (1 + ((t - fl.t1) / spanL) ** 2 + ((fr.t0 - t) / spanR) ** 2);
    if (Math.sqrt(bestD) <= 1.5 + 2 * rms) gap = Math.min(gap, ext / Math.max(dv, 1e-6));
  }
  const tSigma = Math.sqrt(((rms * Math.SQRT2) / Math.max(dv, 1e-6)) ** 2 + miss * miss + gap * gap + (0.1 / fps) ** 2);
  return { t, tSigma, image, vBefore, vAfter, rms };
}

function wristRatio(pose: PersonPose | null, ball: Pt, W: number, H: number): number | null {
  if (!pose) return null;
  const size = bodySize(pose, W, H);
  if (!size || size < 4) return null;
  let best = Infinity;
  for (const i of [LM.lWrist, LM.rWrist]) {
    const w = point(pose, i, W, H);
    if (w) best = Math.min(best, Math.hypot(w.x - ball.x, w.y - ball.y));
  }
  return Number.isFinite(best) ? best / size : null;
}

function insideBox(pose: PersonPose | null, p: Pt, W: number, H: number, pad: number): boolean {
  if (!pose) return false;
  const b = poseBox(pose, W, H);
  if (!b) return false;
  const w = (b.x1 - b.x0) * pad;
  const h = (b.y1 - b.y0) * pad;
  return p.x >= b.x0 - w && p.x <= b.x1 + w && p.y >= b.y0 - h && p.y <= b.y1 + h;
}

/**
 * 区間 [tA, tB] の見えた点に「2 次曲線 2 本」を当てはめ、1 本より大きく良くなる切れ目を探す（打球の変化が小さい奥の打球・
 * 画面の外での打球の検出に使う）。良くならなければ null。
 */
export function changePoint(track: BallTrack, tA: number, tB: number, ctx: EventContext): (Kink & { gain: number }) | null {
  const pts = track.points.filter((p): p is TrackPoint => !!p && !p.interpolated && p.t > tA && p.t < tB);
  if (pts.length < 8) return null;
  const toN = 640 / ctx.width;
  const single = fitPoly(pts);
  if (!single) return null;
  const sse = (f: PolyFit) => f.rms * f.rms * Math.max(1, 2 * (f.n - 3));
  const sse1 = sse(single);
  let best: { s: number; cost: number } | null = null;
  for (let s = 4; s <= pts.length - 4; s++) {
    const fl = fitPoly(pts.slice(0, s));
    const fr = fitPoly(pts.slice(s));
    if (!fl || !fr) continue;
    const cost = sse(fl) + sse(fr);
    if (!best || cost < best.cost) best = { s, cost };
  }
  if (!best) return null;
  const gain = sse1 / Math.max(best.cost, 1e-6);
  const rms1 = single.rms * toN;
  // 1 本で十分（残差が小さい、または 2 本にしても大して良くならない）なら切れ目はない
  if (rms1 < 0.35 || gain < 4) return null;
  // 切れ目の前後の点で折れを求め直す
  const sub: (TrackPoint | null)[] = new Array(track.points.length).fill(null);
  for (const p of pts) sub[p.frame] = p;
  const left = pts[best.s - 1];
  const right = pts[best.s];
  const kFrame = right.frame - left.frame > 1 ? Math.round((left.frame + right.frame) / 2) : left.frame;
  const r = refineKink(sub, kFrame, 6, 14, ctx.fps);
  if (!r) return null;
  const kick = Math.hypot(r.vAfter.x - r.vBefore.x, r.vAfter.y - r.vBefore.y) * toN;
  return { ...r, frame: kFrame, kick, rms: r.rms * toN, dvy: (r.vAfter.y - r.vBefore.y) * toN, gain };
}

/** 折れの候補から、打球とバウンドを決める */
export function detectEvents(track: BallTrack, frames: RallyFrame[], ctx: EventContext): RallyEvent[] {
  const config = ctx.config ?? DEFAULT_RALLY_CONFIG;
  const ev = config.events;
  const W = ctx.width;
  const H = ctx.height;
  const toN = 640 / W;
  const kinks = findKinks(track, ctx);
  const poseDt = 1.5 / Math.max(1, config.frames.poseFps);
  const sidesAt = (t: number, ball?: Pt) => {
    const f = nearestPoseFrame(frames, t, poseDt);
    return f ? assignSides(f.poses, W, H, ctx.court, ball) : { near: null, far: null };
  };
  const ground = (p: Pt) => (ctx.court ? applyH(ctx.court.Hinv, p) : null);
  // 奥の打球の折れがあってよい範囲：奥のベースラインの左右（ダブルス＋余白）の、地面から farHitMaxHeightM まで（画面上の換算）
  const farZone = (() => {
    if (!ctx.court) return null;
    const m = ev.bounceCourtMarginM;
    const L = applyH(ctx.court.H, { x: -COURT.doublesHalfWidth - m, y: COURT.halfLength });
    const R = applyH(ctx.court.H, { x: COURT.doublesHalfWidth + m, y: COURT.halfLength });
    const sL = applyH(ctx.court.H, { x: -COURT.singlesHalfWidth, y: COURT.halfLength });
    const sR = applyH(ctx.court.H, { x: COURT.singlesHalfWidth, y: COURT.halfLength });
    const pxPerM = Math.hypot(sR.x - sL.x, sR.y - sL.y) / COURT.singlesWidth;
    return { x0: Math.min(L.x, R.x), x1: Math.max(L.x, R.x), top: Math.min(L.y, R.y) - pxPerM * ev.farHitMaxHeightM };
  })();
  const plausibleFarHit = (p: Pt) => !farZone || (p.x >= farZone.x0 && p.x <= farZone.x1 && p.y >= farZone.top);

  type Cand = { k: Kink; side: Side; ratio: number | null; pose: PersonPose | null; prio: number };
  const hitCands: Cand[] = [];
  const bounceKinks: Kink[] = [];
  for (const k of kinks) {
    const s = sidesAt(k.t, k.image);
    const g = ground(k.image);
    const nearRatio = wristRatio(s.near, k.image, W, H);
    const farRatio = wristRatio(s.far, k.image, W, H);
    // 手前の人の打球：手首が近い強い上向きの折れ。骨格がなければ「下→上に大きく向きが変わる」＋手前側
    if (k.dvy < 0 && k.kick >= ev.minHitKickPxPerSec) {
      const vb = k.vBefore.y * toN;
      const va = k.vAfter.y * toN;
      // 打球のあとは奥へ飛ぶので画面の上へ大きく動く（手前のバウンドは折れても上へはあまり動かない）
      const upAfter = va < -Math.max(ev.minHitKickPxPerSec * 0.5, 0.3 * Math.max(vb, 0));
      const byWrist = nearRatio != null && nearRatio <= ev.wristNearRatio && upAfter;
      const byShape = vb > 0 && va < -Math.max(ev.minHitKickPxPerSec, 0.5 * vb) && (!g || g.y < 0);
      const wristFar = nearRatio != null && nearRatio > ev.wristNearRatio * 2.5;
      if (byWrist || (byShape && !wristFar)) {
        hitCands.push({ k, side: 'near', ratio: nearRatio, pose: s.near, prio: byWrist ? 2 : 1 });
        continue;
      }
    }
    // 奥の人の打球：強い下向きの折れ（奥の打球は画面ではほとんど折れないので、多くは下の 3D の当てはめで見つける）
    if (!insideBox(s.near, k.image, W, H, 0.3) && plausibleFarHit(k.image)) {
      const strongDown = k.dvy > 0 && k.kick >= ev.minHitKickPxPerSec;
      const wristFar = farRatio != null && farRatio > ev.wristNearRatio * 2.5;
      if (strongDown && !wristFar) {
        hitCands.push({ k, side: 'far', ratio: farRatio, pose: s.far, prio: farRatio != null && farRatio <= ev.wristNearRatio ? 2 : 1 });
        continue;
      }
    }
    // バウンド：縦方向に上向きに折れる（横方向だけの折れは雑音）
    if (k.dvy <= -ev.minBounceKickPxPerSec) bounceKinks.push(k);
  }
  // 手前の「下→上の折れ」が短い間に続き、間に奥の打球がない：前の折れは打つ前のバウンド（手前のコートで跳ねた）。
  // 打球なら球は相手コートまで行って戻るので、次の手前の折れまで時間がかかる
  // 同じ折れが2つの候補になったもの（時刻がほぼ同じ）は、優先度・折れの大きさで1つに
  for (const c of [...hitCands].sort((a, b) => a.k.t - b.k.t)) {
    const twin = hitCands.find((d) => d !== c && d.side === c.side && Math.abs(d.k.t - c.k.t) < ev.minHitIntervalSec * 0.5);
    if (!twin) continue;
    const drop = twin.prio > c.prio || (twin.prio === c.prio && twin.k.kick >= c.k.kick) ? c : twin;
    hitCands.splice(hitCands.indexOf(drop), 1);
  }
  // 手前の折れのすぐあと（球が相手のところへ届く前）の「奥の打球」は、手前で跳ねた球の山の頂上などの見間違い
  for (const c of [...hitCands]) {
    if (c.side !== 'far' || c.prio >= 2) continue;
    if (hitCands.some((d) => d.side === 'near' && c.k.t > d.k.t && c.k.t - d.k.t < ev.farAfterNearMinSec)) hitCands.splice(hitCands.indexOf(c), 1);
  }
  const nearCands = hitCands.filter((c) => c.side === 'near').sort((a, b) => a.k.t - b.k.t);
  for (let j = 0; j + 1 < nearCands.length; j++) {
    const a = nearCands[j];
    const b = nearCands[j + 1];
    const dt = b.k.t - a.k.t;
    if (dt < ev.minHitIntervalSec * 0.5 || dt > ev.nearBounceBeforeHitSec) continue;
    // 前の方がはっきり手首に近い（打球らしい）ときは変えない
    if (a.ratio != null && (b.ratio == null ? a.prio > b.prio : a.ratio * 1.5 < b.ratio)) continue;
    if (hitCands.some((c) => c.side === 'far' && c.k.t > a.k.t && c.k.t < b.k.t)) continue;
    const g = ground(a.k.image);
    if (g && !(g.y < 0.5 && g.y > -COURT.halfLength - ev.bounceCourtMarginM && Math.abs(g.x) < COURT.doublesHalfWidth + ev.bounceCourtMarginM)) continue;
    hitCands.splice(hitCands.indexOf(a), 1);
    if (a.k.dvy <= -ev.minBounceKickPxPerSec) bounceKinks.push(a.k);
  }
  // 打球どうしが近すぎるものは、優先度（手首）・折れの大きさで1つに
  const hits: Cand[] = [];
  for (const c of [...hitCands].sort((a, b) => b.prio - a.prio || b.k.kick - a.k.kick)) {
    if (!hits.some((h) => Math.abs(h.k.t - c.k.t) < ev.minHitIntervalSec)) hits.push(c);
  }
  // 当てはめが合わない折れ（追跡のつなぎ間違い）はバウンドにしない。近すぎる2つは折れの大きい方
  const bounces: BounceEvent[] = [];
  for (const k of [...bounceKinks].sort((a, b) => b.kick - a.kick)) {
    if (k.rms > config.speed.maxFitResidualRmsPx * 2) continue;
    if (hits.some((h) => Math.abs(h.k.t - k.t) < 0.1) || bounces.some((b) => Math.abs(b.t - k.t) < 0.15)) continue;
    const b = makeBounce(k, ctx);
    if (b) bounces.push(b);
  }

  // 2 つのバウンドの間に打球が見つからず、バウンドの側が入れ替わっていれば、間の打球を切れ目探しで見つける
  const sideOfBounce = (b: BounceEvent): Side | null => (b.court ? (b.court.y < 0 ? 'near' : 'far') : null);
  const firstT = track.points.find((p) => p)?.t ?? 0;
  const sorted = [...bounces].sort((a, b) => a.t - b.t);
  const gaps: { tA: number; tB: number; side: Side }[] = [];
  for (let i = 0; i <= sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (!b) break;
    const sb = sideOfBounce(b);
    if (!sb) continue;
    // b の球を打ったのは b と反対側の人
    const hitter: Side = sb === 'near' ? 'far' : 'near';
    const tA = a ? a.t : Math.max(firstT, b.t - 3);
    if (a && sideOfBounce(a) === sb) continue; // 同じ側で2回バウンド＝打ち返されていない
    if (hits.some((h) => h.k.t > tA && h.k.t < b.t)) continue;
    gaps.push({ tA: tA + 1.5 / ctx.fps, tB: b.t - 1.5 / ctx.fps, side: hitter });
  }
  // 奥の打球は折れが小さく時刻がぶれやすいので、前後のバウンドの間の切れ目探しで時刻を求め直す
  for (const h of hits) {
    if (h.side !== 'far') continue;
    const before = sorted.filter((b) => b.t < h.k.t).pop();
    const after = sorted.find((b) => b.t > h.k.t);
    const tA = before ? before.t + 1.5 / ctx.fps : h.k.t - 0.5;
    const tB = after ? after.t - 1.5 / ctx.fps : h.k.t + 0.5;
    const cp = changePoint(track, Math.max(tA, h.k.t - 0.6), Math.min(tB, h.k.t + 0.6), ctx);
    if (cp && Math.abs(cp.t - h.k.t) < 0.3 && cp.tSigma <= h.k.tSigma * 1.5) h.k = { ...cp, kick: Math.max(cp.kick, h.k.kick) };
  }
  // 3D の当てはめ：バウンドの間の打球（特に奥の打球）の検出と時刻
  const P = ctx.court ? projectionOfCourt(ctx.court, W, H) : null;
  const solved = new Set<number>();
  if (P) {
    const obs = track.points.filter((p): p is TrackPoint => !!p && !p.interpolated);
    for (let i = 0; i < sorted.length; i++) {
      const b = sorted[i];
      const a = sorted[i - 1];
      const sb = sideOfBounce(b);
      if (!sb || !b.court) continue;
      if (a && (!a.court || sideOfBounce(a) === sb)) continue;
      const hitter: Side = sb === 'near' ? 'far' : 'near';
      // 前にバウンドがなければ（サーブ）、トスの側は起点の位置も未知として当てはめる
      const tA = a ? a.t : Math.max(firstT, b.t - 2.5);
      const anchorA = a ? { t: a.t, x: a.court!.x, y: a.court!.y } : { t: tA, x: 0, y: 0, free: true };
      const h3 = hitBetweenBounces(P, anchorA, { t: b.t, x: b.court.x, y: b.court.y }, obs.filter((p) => p.t >= tA), ctx.fps);
      if (!h3 || h3.rms * toN > config.speed.maxFitResidualRmsPx) continue;
      // 打点は打った人の側（ネットより手前／奥）、高さは 0〜4m
      if ((hitter === 'near') !== h3.pos[1] < 0) continue;
      const k: Kink = {
        frame: Math.round(h3.t * ctx.fps),
        t: h3.t,
        tSigma: h3.tSigma,
        image: h3.image,
        vBefore: { x: 0, y: 0 },
        vAfter: { x: 0, y: 0 },
        // 前後のバウンドからの 3D の当てはめで見つけた打球：画面の折れ（kick）は測っていないので、信頼度は当てはめの残差（fitC）
        // で決める（kickC=1）。前は下限の値を入れていたため、正しい奥の打球がすべて信頼度 0.5 になり、球速の判定に使えなかった
        // （品質チェック RA-4。合成データで較正：奥の正しい打球 0.5 → 0.99）
        kick: ev.minHitKickPxPerSec * 2,
        dvy: 0,
        rms: h3.rms * toN,
      };
      const existing = hits.find((h) => h.k.t > tA && h.k.t < b.t && h.side === hitter);
      if (existing) {
        // 手前の打球は画面の折れが大きく時刻が確か。奥の打球は 3D の方が確か
        if (hitter === 'far' || Math.abs(existing.k.t - h3.t) > 0.15) existing.k = { ...k, kick: existing.k.kick };
      } else {
        const s2 = sidesAt(h3.t, h3.image);
        hits.push({ k, side: hitter, ratio: wristRatio(s2[hitter], h3.image, W, H), pose: s2[hitter], prio: 0 });
      }
      solved.add(i);
    }
  }
  for (const g of gaps) {
    if (P && sorted.some((b, i) => solved.has(i) && Math.abs(b.t - g.tB - 1.5 / ctx.fps) < 1e-6)) continue;
    const cp = changePoint(track, g.tA, g.tB, ctx);
    if (!cp) continue;
    const s = sidesAt(cp.t, cp.image);
    const pose = s[g.side];
    const ratio = wristRatio(pose, cp.image, W, H);
    hits.push({ k: cp, side: g.side, ratio, pose, prio: 0 });
  }

  // 奥の人の打球は、球がネットより奥にあるはず。空中の球を地面に写すと実際より奥に写る（カメラから遠ざかる）ので、
  // 写した点でさえ手前側（y < -farHitNearMarginM）なら、球は確実に手前側にあり奥の打球ではない
  // （実動画 IMG_4366：手前の選手のスイングの位置で「奥の打球」が出て、参考の着地点を作っていた）
  const physicallyPossible = (h: Cand) => {
    if (h.side !== 'far' || !ctx.court) return true;
    const g = applyH(ctx.court.Hinv, h.k.image);
    // 地平線より上の点は地面に写らない（カメラの後ろになる）ので何も言えない
    if (!projectsInFront(ctx.court.H, g)) return true;
    return !(g.y < -ev.farHitNearMarginM);
  };
  const events: RallyEvent[] = [
    ...hits.filter(physicallyPossible).map((h) => makeHit(h.k, h.side, h.pose, h.ratio, ev.wristNearRatio, ctx)),
    ...bounces,
  ];
  events.sort((a, b) => a.t - b.t);
  return events;
}

function makeHit(k: Kink, side: Side, pose: PersonPose | null, ratio: number | null, nearRatio: number, ctx: EventContext): HitEvent {
  const config = ctx.config ?? DEFAULT_RALLY_CONFIG;
  const kickC = Math.min(1, k.kick / (config.events.minHitKickPxPerSec * 2));
  const wristC = ratio == null ? 0.7 : ratio <= nearRatio ? 1 : 0.5;
  const fitC = 1 / (1 + (k.rms / config.speed.maxFitResidualRmsPx) ** 2);
  return {
    kind: 'hit',
    frame: k.frame,
    t: k.t,
    tSigma: timeSigma(k.tSigma, ctx),
    image: k.image,
    side,
    confidence: round3(kickC * wristC * (0.5 + 0.5 * fitC)),
    pose,
    wristDistRatio: ratio == null ? null : round3(ratio),
  };
}

function makeBounce(k: Kink, ctx: EventContext): BounceEvent | null {
  const config = ctx.config ?? DEFAULT_RALLY_CONFIG;
  let court: Pt | null = null;
  let sigmaM: number | null = null;
  let inside = 1;
  if (ctx.court) {
    court = applyH(ctx.court.Hinv, k.image);
    const m = config.events.bounceCourtMarginM;
    if (Math.abs(court.x) > 5.485 + m || Math.abs(court.y) > 11.885 + m) return null; // コートから遠すぎる折れは捨てる
    // 1px あたりの地面の長さ（大きい方向）× 画面上の不確かさ
    const sigPx = Math.max(config.speed.bounceMinSigmaPx * (ctx.width / 640), k.rms * (ctx.width / 640));
    const ax = applyH(ctx.court.Hinv, { x: k.image.x + 1, y: k.image.y });
    const ay = applyH(ctx.court.Hinv, { x: k.image.x, y: k.image.y + 1 });
    const mPerPx = Math.max(Math.hypot(ax.x - court.x, ax.y - court.y), Math.hypot(ay.x - court.x, ay.y - court.y));
    sigmaM = sigPx * mPerPx;
    if (Math.abs(court.x) > 5.485 || Math.abs(court.y) > 11.885) inside = 0.7;
  }
  const kickC = Math.min(1, k.kick / (config.events.minBounceKickPxPerSec * 3));
  const fitC = 1 / (1 + (k.rms / config.speed.maxFitResidualRmsPx) ** 2);
  return {
    kind: 'bounce',
    frame: k.frame,
    t: k.t,
    tSigma: timeSigma(k.tSigma, ctx),
    image: k.image,
    court: court ? { x: round3(court.x), y: round3(court.y) } : null,
    sigmaM: sigmaM == null ? null : round3(sigmaM),
    residualPx: round3(k.rms),
    confidence: round3(kickC * inside * (0.5 + 0.5 * fitC)),
  };
}

/** 時刻の不確かさ（1σ、秒）に下限（config.speed.minTimeSigmaFrames コマ）を置く（品質チェック RA-3） */
function timeSigma(tSigma: number, ctx: EventContext): number {
  const config = ctx.config ?? DEFAULT_RALLY_CONFIG;
  return Math.max(tSigma, config.speed.minTimeSigmaFrames / ctx.fps);
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
