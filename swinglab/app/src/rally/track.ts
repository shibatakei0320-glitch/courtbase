/**
 * ボールの追跡：候補点を時間方向につないで1本の軌跡にする。
 *
 *   1. 短い軌跡（トラックレット）：等加速度モデルで次の位置を予測し、ゲートの中の候補と貪欲に対応づける
 *   2. トラックレットの選別：点が少ない・ほとんど動かない（照明・ラインのちらつき）ものを捨てる
 *   3. 外れ値：前後それぞれの数点から外挿した位置のどちらにも合わない点を捨てる（打球・バウンドの折れで消さないため）
 *   4. トラックレットどうしをつなぐ：時間・位置の連続性で、点数の合計が最大になる並びを選ぶ（yan2007 の考え方、研究部§2.3-5）
 *   5. 欠けの補間：maxGapFrames（30fps で 2、60fps で 3）以下の欠けだけ補間する
 */
import { personBoxes, type Box } from './ball';
import { byFps, DEFAULT_RALLY_CONFIG, type RallyConfig } from './config';
import type { BallCandidate, BallTrack, Pt, RallyFrame, TrackPoint } from './types';

type Obs = { frame: number; t: number; x: number; y: number; score: number };
type Tracklet = { obs: Obs[]; missed: number; closed: boolean };

/** 等加速度の外挿（最後の3点まで）。frame の位置を返す */
function predict(obs: Obs[], frame: number): Pt {
  const n = obs.length;
  const a = obs[n - 1];
  if (n === 1) return { x: a.x, y: a.y };
  const b = obs[n - 2];
  const dtab = a.frame - b.frame;
  const vx = (a.x - b.x) / dtab;
  const vy = (a.y - b.y) / dtab;
  const dt = frame - a.frame;
  if (n === 2) return { x: a.x + vx * dt, y: a.y + vy * dt };
  const c = obs[n - 3];
  const dtbc = b.frame - c.frame;
  const vx0 = (b.x - c.x) / dtbc;
  const vy0 = (b.y - c.y) / dtbc;
  const ax = (vx - vx0) / ((dtab + dtbc) / 2);
  const ay = (vy - vy0) / ((dtab + dtbc) / 2);
  return { x: a.x + vx * dt + 0.5 * ax * dt * dt, y: a.y + vy * dt + 0.5 * ay * dt * dt };
}

export type TrackOptions = {
  config?: RallyConfig;
  fps: number;
  /** 解析フレームの幅（px）。ゲート等を 640 幅から換算する */
  width: number;
  /** 解析フレームの高さ（px）。骨格の枠の換算に使う */
  height?: number;
  /** 候補を残すかどうか（コートの範囲の外を捨てるなど） */
  keep?: (c: BallCandidate) => boolean;
};

/**
 * 止まっている物（照明・反射・画面の光る所・揺れる旗など）の候補を見つける。
 * 同じ場所（基準の座標の小さな升目）に何度も候補が出る所は、ボールではない（ボールは同じ所に何十コマも留まらない）。
 * 返り値は「候補を残すか」。升目の数え方：その升目と周りの 8 升目の合計（光る所の 1px のゆれを吸収）。
 * 場面の区間（camera.seg）ごとに別に数える（区間ごとに基準の座標が違う）。
 */
export function staticCandidateFilter(frames: RallyFrame[], opts: TrackOptions): (c: BallCandidate, fr: RallyFrame) => boolean {
  const config = opts.config ?? DEFAULT_RALLY_CONFIG;
  const cfg = config.track;
  const cell = Math.max(1, cfg.staticCellPx * (opts.width / 640));
  const counts = new Map<number, number>();
  const key = (x: number, y: number, seg: number) => seg * 2 ** 26 + (Math.floor(y / cell) + 4096) * 8192 + (Math.floor(x / cell) + 4096);
  let n = 0;
  // 人の中の候補は数えない・消さない（人はよく同じ所に立つ。人の中の候補は検出で弱めてある）
  const boxesAt = personBoxesAround(frames, opts);
  for (let fi = 0; fi < frames.length; fi++) {
    const fr = frames[fi];
    if (!fr.balls?.length) continue;
    n++;
    const seen = new Set<number>();
    const boxes = boxesAt(fi);
    for (const c of fr.balls) {
      if (inAnyBox(boxes, c)) continue;
      const k = key(c.x, c.y, fr.camera?.seg ?? 0);
      if (seen.has(k)) continue;
      seen.add(k);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  const limit = Math.max(cfg.staticMinFrames * (opts.fps / 30), cfg.staticMinFraction * n);
  const hot = new Set<number>();
  for (const [k, v] of counts) {
    let sum = v;
    for (const d of [-8193, -8192, -8191, -1, 1, 8191, 8192, 8193]) sum += counts.get(k + d) ?? 0;
    if (sum >= limit) hot.add(k);
  }
  if (!hot.size) return () => true;
  return (c, fr) => !hot.has(key(c.x, c.y, fr.camera?.seg ?? 0));
}

/** コマ番号（frames の添字）→ その前後の骨格の人の枠（解析フレームの px） */
function personBoxesAround(frames: RallyFrame[], opts: TrackOptions): (fi: number) => Box[] {
  const W = opts.width;
  const H = opts.height ?? Math.round((opts.width * 9) / 16);
  const cache = new Map<number, Box[]>();
  return (fi) => {
    for (let d = 0; d <= 3; d++) {
      for (const k of [fi - d, fi + d]) {
        const f = frames[k];
        if (!f?.poses) continue;
        let b = cache.get(k);
        if (!b) {
          b = personBoxes(f.poses, W, H, 0.15);
          cache.set(k, b);
        }
        return b;
      }
    }
    return [];
  };
}

function inAnyBox(boxes: Box[], p: Pt): boolean {
  for (const b of boxes) if (p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1) return true;
  return false;
}

export function buildTracklets(frames: RallyFrame[], opts: TrackOptions): Obs[][] {
  const config = opts.config ?? DEFAULT_RALLY_CONFIG;
  const cfg = config.track;
  const scale = opts.width / 640;
  const maxGap = byFps(cfg.maxGapFrames, opts.fps);
  // 1 コマで動ける最大（30fps で 640 幅 90px、研究部§2.2 の表：手前 25m/s で 84px）
  const maxJump = 95 * scale * (30 / opts.fps);
  const active: Tracklet[] = [];
  const done: Tracklet[] = [];
  const still = staticCandidateFilter(frames, opts);
  for (const fr of frames) {
    const cands = (fr.balls ?? []).filter((c) => (!opts.keep || opts.keep(c)) && still(c, fr));
    // 対応づけの候補（コストの小さい順に貪欲に）
    const pairs: { ti: number; ci: number; cost: number }[] = [];
    active.forEach((tr, ti) => {
      const last = tr.obs[tr.obs.length - 1];
      const gapF = fr.i - last.frame;
      const p = predict(tr.obs, fr.i);
      const gate = tr.obs.length >= 2 ? (cfg.gatePx + cfg.gateGrowPx * (gapF - 1)) * scale : maxJump * gapF;
      cands.forEach((c, ci) => {
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d <= gate) pairs.push({ ti, ci, cost: d / gate - 0.3 * c.score - 0.05 * Math.min(tr.obs.length, 6) });
      });
    });
    pairs.sort((a, b) => a.cost - b.cost);
    const usedT = new Set<number>();
    const usedC = new Set<number>();
    for (const p of pairs) {
      if (usedT.has(p.ti) || usedC.has(p.ci)) continue;
      usedT.add(p.ti);
      usedC.add(p.ci);
      const c = cands[p.ci];
      active[p.ti].obs.push({ frame: fr.i, t: fr.t, x: c.x, y: c.y, score: c.score });
    }
    // 新しいトラックレット
    cands.forEach((c, ci) => {
      if (usedC.has(ci) || c.score < cfg.minStartScore) return;
      active.push({ obs: [{ frame: fr.i, t: fr.t, x: c.x, y: c.y, score: c.score }], missed: 0, closed: false });
    });
    // 閉じる
    for (let k = active.length - 1; k >= 0; k--) {
      const tr = active[k];
      const last = tr.obs[tr.obs.length - 1];
      if (fr.i - last.frame > maxGap) {
        done.push(tr);
        active.splice(k, 1);
      }
    }
  }
  done.push(...active);
  const minTravel = cfg.minTravelPx * scale;
  return done
    .map((tr) => removeOutliers(tr.obs, cfg.outlierPx * scale))
    .filter((obs) => {
      if (obs.length < cfg.minTrackPoints) return false;
      let travel = 0;
      for (const o of obs) travel = Math.max(travel, Math.hypot(o.x - obs[0].x, o.y - obs[0].y));
      return travel >= minTravel;
    });
}

/** 前の数点・後の数点からの外挿のどちらにも合わない点を捨てる */
function removeOutliers(obs: Obs[], tol: number): Obs[] {
  if (obs.length < 5) return obs;
  const keep: Obs[] = [];
  for (let i = 0; i < obs.length; i++) {
    const o = obs[i];
    const before = obs.slice(Math.max(0, i - 3), i);
    const after = obs.slice(i + 1, i + 4).reverse();
    let ok = false;
    let tested = false;
    if (before.length >= 3) {
      tested = true;
      const p = predict(before, o.frame);
      if (Math.hypot(p.x - o.x, p.y - o.y) <= tol * (o.frame - before[before.length - 1].frame)) ok = true;
    }
    if (!ok && after.length >= 3) {
      tested = true;
      // 逆向きの外挿（frame を反転して同じ式を使う）
      const rev = after.map((q) => ({ ...q, frame: -q.frame }));
      const p = predict(rev, -o.frame);
      if (Math.hypot(p.x - o.x, p.y - o.y) <= tol * (after[after.length - 1].frame - o.frame)) ok = true;
    }
    if (ok || !tested) keep.push(o);
  }
  return keep;
}

/** 点の列に、コマ番号の 2 次式（点が少なければ 1 次・定数）を当てはめる。返り値は f → 位置 */
function fitFrames(obs: Obs[]): (f: number) => Pt {
  const n = obs.length;
  if (n === 1) return () => ({ x: obs[0].x, y: obs[0].y });
  const deg = n >= 4 ? 2 : 1;
  const m = deg + 1;
  const f0 = obs.reduce((s, o) => s + o.frame, 0) / n;
  const A = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  const bx = new Array<number>(m).fill(0);
  const by = new Array<number>(m).fill(0);
  for (const o of obs) {
    const d = o.frame - f0;
    const pw = [1, d, d * d];
    for (let i = 0; i < m; i++) {
      bx[i] += pw[i] * o.x;
      by[i] += pw[i] * o.y;
      for (let j = 0; j < m; j++) A[i][j] += pw[i] * pw[j];
    }
  }
  const cx = solveSmall(A, bx);
  const cy = solveSmall(A, by);
  if (!cx || !cy) {
    const a = obs[n - 1];
    return () => ({ x: a.x, y: a.y });
  }
  return (f) => {
    const d = f - f0;
    return { x: cx[0] + cx[1] * d + (cx[2] ?? 0) * d * d, y: cy[0] + cy[1] * d + (cy[2] ?? 0) * d * d };
  };
}

function solveSmall(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9) return null;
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

/**
 * つなぎ目のずれ（px）：前のトラックレットの終わりの放物線を前へ、後のトラックレットの始まりの放物線を後ろへ延ばし、
 * 欠けの間（両端を含む）でいちばん近づく距離。まっすぐ続く飛行なら欠けの全体で、打球・バウンドで折れたなら折れた所で近づく。
 * 別の物（人・別のコートの球）に乗り移ると、どこでも近づかない。
 */
function linkGap(a: Obs[], b: Obs[]): number {
  const ea = a[a.length - 1];
  const sb = b[0];
  const pa = fitFrames(a.slice(-6));
  const pb = fitFrames(b.slice(0, 6));
  let best = Infinity;
  for (let f = ea.frame; f <= sb.frame; f++) {
    // 延ばす長さが長いほど外れやすい：短い方の側の実測（端の点）も使う
    const qa = f === ea.frame ? ea : pa(f);
    const qb = f === sb.frame ? sb : pb(f);
    best = Math.min(best, Math.hypot(qa.x - qb.x, qa.y - qb.y));
  }
  return best;
}

/** 一続きの飛行としてのずれ：前の放物線を後の始まりまで、後の放物線を前の終わりまで延ばした、近い方の距離 */
function straightGap(a: Obs[], b: Obs[]): number {
  const ea = a[a.length - 1];
  const sb = b[0];
  if (a.length < 3 && b.length < 3) return Infinity;
  const pa = a.length >= 3 ? fitFrames(a.slice(-6))(sb.frame) : null;
  const pb = b.length >= 3 ? fitFrames(b.slice(0, 6))(ea.frame) : null;
  return Math.min(pa ? Math.hypot(pa.x - sb.x, pa.y - sb.y) : Infinity, pb ? Math.hypot(pb.x - ea.x, pb.y - ea.y) : Infinity);
}

/**
 * 放物線（コマ番号の 2 次式）への当てはまり：7 点ずつの窓で当てはめた残差 RMS の下から 4 分の 1（打球・バウンドの折れを
 * 含む窓は効かない）。1.5px（640 幅）で 0.5
 */
function smoothness(o: Obs[], scale: number): number {
  if (o.length < 6) return 1;
  const w = Math.min(7, o.length);
  const rs: number[] = [];
  for (let s = 0; s + w <= o.length; s += 2) {
    const win = o.slice(s, s + w);
    const f = fitFrames(win);
    let ss = 0;
    for (const q of win) {
      const p = f(q.frame);
      ss += (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
    }
    rs.push(Math.sqrt(ss / Math.max(1, w - 3)));
  }
  rs.sort((a, b) => a - b);
  // 下から 4 分の 1（折れを含む窓が半分を超える短いトラックレットでも、折れのない窓で測る）
  const rms = rs[Math.floor((rs.length - 1) / 4)] / scale;
  return 1 / (1 + (rms / 1.5) ** 2);
}

/**
 * トラックレットを時間順につなぎ、点数（候補スコアの合計）が最大になる並びを選ぶ（重なりは不可）。
 * つなぎ目は、前後の放物線が欠けの間で近づくこと（重力で曲がる飛行、バウンド・打球での折れ。研究部§2.3-5）。
 */
function linkTracklets(tracklets: Obs[][], opts: TrackOptions): Obs[][] {
  const config = opts.config ?? DEFAULT_RALLY_CONFIG;
  const cfg = config.track;
  const scale = opts.width / 640;
  const maxJump = 95 * scale * (30 / opts.fps);
  const maxLinkFrames = Math.round(opts.fps * 1.5);
  const ts = [...tracklets].sort((a, b) => a[0].frame - b[0].frame);
  // 価値：候補のスコアの合計＋点の数。放物線に乗らないがたついた動き（人の手足・揺れる物）は下げる
  const value = ts.map((o) => (o.reduce((s, q) => s + q.score, 0) + 0.5 * o.length) * smoothness(o, scale));
  const best = value.slice();
  const prev = new Array<number>(ts.length).fill(-1);
  for (let j = 0; j < ts.length; j++) {
    const sj = ts[j][0];
    for (let i = 0; i < j; i++) {
      const ei = ts[i][ts[i].length - 1];
      if (ei.frame >= sj.frame) continue;
      const g = sj.frame - ei.frame;
      if (g > maxLinkFrames) continue;
      const d = Math.hypot(sj.x - ei.x, sj.y - ei.y);
      if (d > maxJump * Math.min(g, 8)) continue;
      // 放物線どうしが近づかないつなぎ（別の物への乗り移り）は採らない。欠けが長いほど延ばした先の誤差を許す。
      // 長い欠け（隠れ・画面の外）は、折れ（打球・バウンド）をまたがない一続きの飛行としてだけつなぐ
      const short = g <= cfg.linkKinkMaxGapFrames;
      if (!short && (ts[i].length < 5 || ts[j].length < 5)) continue;
      const gate = (short ? cfg.gatePx + cfg.gateGrowPx * (g - 1) : cfg.gatePx + 3 * g) * scale;
      const miss = short ? linkGap(ts[i], ts[j]) : straightGap(ts[i], ts[j]);
      if (miss > gate) continue;
      const cand = best[i] + value[j] - 0.15 * g - 3 * (miss / gate) ** 2;
      if (cand > best[j]) {
        best[j] = cand;
        prev[j] = i;
      }
    }
  }
  // 最良の終わりから辿る。残りの時間帯にも別の連鎖があれば足す（ラリーが複数ある動画）
  const chosen = new Set<number>();
  const order = best.map((v, k) => k).sort((a, b) => best[b] - best[a]);
  const taken: [number, number][] = [];
  for (const end of order) {
    const chain: number[] = [];
    let k = end;
    let clash = false;
    while (k >= 0) {
      if (chosen.has(k)) {
        clash = true;
        break;
      }
      chain.push(k);
      k = prev[k];
    }
    if (clash) continue;
    const s = ts[chain[chain.length - 1]][0].frame;
    const e = ts[chain[0]][ts[chain[0]].length - 1].frame;
    if (taken.some(([a, b]) => !(e < a || s > b))) continue;
    if (best[end] < 3) continue;
    taken.push([s, e]);
    chain.forEach((c) => chosen.add(c));
  }
  return ts.filter((_, k) => chosen.has(k));
}

/** 候補点から軌跡を作る */
export function trackBall(frames: RallyFrame[], opts: TrackOptions): BallTrack {
  const config = opts.config ?? DEFAULT_RALLY_CONFIG;
  const maxGap = byFps(config.track.maxGapFrames, opts.fps);
  const tracklets = buildTracklets(frames, opts);
  const linked = linkTracklets(tracklets, opts);
  const nFrames = frames.length ? frames[frames.length - 1].i + 1 : 0;
  const tOf = new Map<number, number>();
  for (const f of frames) tOf.set(f.i, f.t);
  const points: (TrackPoint | null)[] = new Array(nFrames).fill(null);
  const all: Obs[] = linked.flat().sort((a, b) => a.frame - b.frame);
  for (const o of all) points[o.frame] = { frame: o.frame, t: o.t, x: o.x, y: o.y, interpolated: false, score: o.score };
  // 欠けの補間（maxGap 以下）。前後2点ずつがあれば2次、なければ直線
  for (let k = 0; k + 1 < all.length; k++) {
    const a = all[k];
    const b = all[k + 1];
    const gap = b.frame - a.frame - 1;
    if (gap <= 0 || gap > maxGap) continue;
    for (let f = a.frame + 1; f < b.frame; f++) {
      const u = (f - a.frame) / (b.frame - a.frame);
      points[f] = {
        frame: f,
        t: tOf.get(f) ?? a.t + (b.t - a.t) * u,
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        interpolated: true,
        score: 0,
      };
    }
  }
  const segments = linked.map((o) => ({ start: o[0].frame, end: o[o.length - 1].frame, score: Math.round(o.reduce((s, q) => s + q.score, 0) * 100) / 100 }));
  return { points, segments };
}
