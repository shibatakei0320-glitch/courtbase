/**
 * ボールの追跡：候補点を時間方向につないで1本の軌跡にする。
 *
 *   1. 短い軌跡（トラックレット）：等加速度モデルで次の位置を予測し、ゲートの中の候補と貪欲に対応づける
 *   2. トラックレットの選別：点が少ない・ほとんど動かない（照明・ラインのちらつき）ものを捨てる
 *   3. 外れ値：前後それぞれの数点から外挿した位置のどちらにも合わない点を捨てる（打球・バウンドの折れで消さないため）
 *   4. トラックレットどうしをつなぐ：時間・位置の連続性で、点数の合計が最大になる並びを選ぶ（yan2007 の考え方、研究部§2.3-5）
 *   5. 欠けの補間：maxGapFrames（30fps で 2、60fps で 3）以下の欠けだけ補間する
 */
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
  /** 候補を残すかどうか（コートの範囲の外を捨てるなど） */
  keep?: (c: BallCandidate) => boolean;
};

export function buildTracklets(frames: RallyFrame[], opts: TrackOptions): Obs[][] {
  const config = opts.config ?? DEFAULT_RALLY_CONFIG;
  const cfg = config.track;
  const scale = opts.width / 640;
  const maxGap = byFps(cfg.maxGapFrames, opts.fps);
  // 1 コマで動ける最大（30fps で 640 幅 90px、研究部§2.2 の表：手前 25m/s で 84px）
  const maxJump = 95 * scale * (30 / opts.fps);
  const active: Tracklet[] = [];
  const done: Tracklet[] = [];
  for (const fr of frames) {
    const cands = (fr.balls ?? []).filter((c) => !opts.keep || opts.keep(c));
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

/**
 * トラックレットを時間順につなぎ、点数（候補スコアの合計）が最大になる並びを選ぶ（重なりは不可）。
 * つなぎ目は位置が飛びすぎていないこと（1 コマあたり maxJump 以内）。
 */
function linkTracklets(tracklets: Obs[][], opts: TrackOptions): Obs[][] {
  const scale = opts.width / 640;
  const maxJump = 95 * scale * (30 / opts.fps);
  const maxLinkFrames = Math.round(opts.fps * 1.5);
  const ts = [...tracklets].sort((a, b) => a[0].frame - b[0].frame);
  const value = ts.map((o) => o.reduce((s, q) => s + q.score, 0) + 0.5 * o.length);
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
      const cand = best[i] + value[j] - 0.05 * g;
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
