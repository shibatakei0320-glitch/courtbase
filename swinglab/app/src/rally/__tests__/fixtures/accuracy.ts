/** 合成ラリーの真値と解析結果の照合（着地点の誤差 m・球速の誤差 %・打球の見つかり方） */
import { appendFileSync } from 'node:fs';

import { analyzeRally } from '../../pipeline';
import type { RallyEngineResult, Shot } from '../../types';
import type { Rally, TrueShot } from './synthRally';
import { makeRallyFrames, type VideoScenario } from './synthVideo';

export type Accuracy = {
  hitsFound: number;
  hitsTotal: number;
  extraHits: number;
  sideCorrect: number;
  landingErrM: number[];
  speedErrPct: number[];
  speedShown: number;
  hitTimeErrMs: number[];
  bounceTimeErrMs: number[];
  strokeCorrect: number;
  strokeShown: number;
  selfShots: number;
};

export function matchShots(rally: Rally, res: RallyEngineResult): { truth: TrueShot; shot: Shot | null }[] {
  return rally.shots.map((truth) => ({ truth, shot: res.shots.find((s) => Math.abs(s.t - truth.hitT) < 0.12) ?? null }));
}

export function accuracy(rally: Rally, res: RallyEngineResult): Accuracy {
  const m = matchShots(rally, res);
  const found = m.filter((x) => x.shot);
  const acc: Accuracy = {
    hitsFound: found.length,
    hitsTotal: m.length,
    extraHits: res.shots.length - found.length,
    sideCorrect: found.filter((x) => x.shot!.detail.side === x.truth.hitter).length,
    landingErrM: [],
    speedErrPct: [],
    speedShown: 0,
    hitTimeErrMs: [],
    bounceTimeErrMs: [],
    strokeCorrect: 0,
    strokeShown: 0,
    selfShots: m.filter((x) => x.truth.hitter === 'near').length,
  };
  for (const { truth, shot } of found) {
    if (!shot) continue;
    acc.hitTimeErrMs.push(Math.abs(shot.t - truth.hitT) * 1000);
    if (shot.bounce) acc.landingErrM.push(Math.hypot(shot.bounce.x - truth.landing.x, shot.bounce.y - truth.landing.y));
    if (shot.bounceT != null) acc.bounceTimeErrMs.push(Math.abs(shot.bounceT - truth.bounceT) * 1000);
    if (shot.speedKmh != null) {
      acc.speedShown++;
      acc.speedErrPct.push((Math.abs(shot.speedKmh - truth.avgSpeedKmh) / truth.avgSpeedKmh) * 100);
    }
    if (shot.by === 'self' && shot.type) {
      acc.strokeShown++;
      if (shot.type === truth.stroke) acc.strokeCorrect++;
    }
  }
  return acc;
}

/**
 * 時刻の不確かさの較正（品質チェック RA-3）：見つけた打球・バウンドの「真の時刻とのずれ ÷ tSigma」。
 * tSigma が小さく出すぎていれば大きくなる。0.12 秒より離れた（別の事象の）組は入れない
 */
export function timeZ(rally: Rally, res: RallyEngineResult): number[] {
  const out: number[] = [];
  for (const e of res.events) {
    let err = Infinity;
    for (const s of rally.shots) {
      const tt = e.kind === 'hit' ? s.hitT : s.bounceT;
      if (Math.abs(e.t - tt) < Math.abs(err)) err = e.t - tt;
    }
    if (Math.abs(err) < 0.12) out.push(Math.abs(err) / e.tSigma);
  }
  return out;
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
export const max = (xs: number[]) => (xs.length ? Math.max(...xs) : NaN);

export function describeAccuracy(name: string, a: Accuracy, msPerFrame?: number): string {
  const f = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  return (
    `${name}: hits ${a.hitsFound}/${a.hitsTotal} (extra ${a.extraHits}, side ok ${a.sideCorrect}), ` +
    `landing err mean ${f(mean(a.landingErrM))} / max ${f(max(a.landingErrM))} m (n=${a.landingErrM.length}), ` +
    `speed err mean ${f(mean(a.speedErrPct), 1)} / max ${f(max(a.speedErrPct), 1)} % (shown ${a.speedShown}/${a.hitsTotal}), ` +
    `hit t err ${f(mean(a.hitTimeErrMs), 0)} ms, bounce t err ${f(mean(a.bounceTimeErrMs), 0)} ms, stroke ${a.strokeCorrect}/${a.strokeShown} (self ${a.selfShots})` +
    (msPerFrame != null ? `, frame ${msPerFrame.toFixed(1)} ms (render+detect, Node)` : '')
  );
}

/** RALLY_REPORT=ファイル名 のとき、精度の1行を書き足す（最終報告用） */
export function runScenario(name: string, rally: Rally, sc: VideoScenario) {
  const { frames, config, msPerFrame } = makeRallyFrames(rally, sc);
  const res = analyzeRally(frames, { config });
  const acc = accuracy(rally, res);
  if (process.env.RALLY_REPORT) appendFileSync(process.env.RALLY_REPORT, describeAccuracy(name, acc, msPerFrame) + '\n');
  return { res, acc, frames };
}
