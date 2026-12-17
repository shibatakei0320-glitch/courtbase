/** 合成ラリーの通し（ノイズ・欠け・手ブレ、60fps、相手のサーブ、骨格なし） */
import { describe, expect, it } from 'vitest';

import { max, runScenario } from './fixtures/accuracy';
import { opponentServeRally, standardRally } from './fixtures/synthRally';

describe('rally pipeline, robustness', () => {
  it('noise 8, 8% dropped frames, ±0.3px shake (stabilized)', () => {
    const rally = standardRally();
    const { acc } = runScenario('day 30fps noise8 + 8% drops + 0.3px shake', rally, {
      videoWidth: 960,
      videoHeight: 540,
      fps: 30,
      noise: 8,
      dropRate: 0.08,
      shakePx: 0.3,
      seed: 21,
    });
    // 奥の打球（画面上で数 px の動き）は、コートのわずか（0.1px）な違いでも見つかったり外れたりする境目にある。
    // 現状 5〜6/8。見落としは「打点不明」として数値を出さないだけで、誤った数値は出さない（下の extraHits と誤差で確かめる）
    expect(acc.hitsFound).toBeGreaterThanOrEqual(acc.hitsTotal - 3);
    expect(acc.extraHits).toBeLessThanOrEqual(1);
    expect(max(acc.landingErrM)).toBeLessThan(0.75);
    expect(acc.speedShown).toBeGreaterThanOrEqual(4);
    expect(max(acc.speedErrPct)).toBeLessThan(8);
  }, 120_000);

  it('±0.6px shake: landings stay accurate even when some hits are missed (known limit)', () => {
    const rally = standardRally();
    const { acc } = runScenario('day 30fps 0.6px shake (known limit)', rally, { videoWidth: 960, videoHeight: 540, fps: 30, noise: 3, shakePx: 0.6, seed: 21 });
    expect(acc.hitsFound).toBeGreaterThanOrEqual(4);
    expect(max(acc.landingErrM)).toBeLessThan(0.5);
    expect(max(acc.speedErrPct)).toBeLessThan(10);
  }, 120_000);

  it('60fps, opponent serve: serve speed is given separately, the return is marked', () => {
    const rally = opponentServeRally();
    const { res, acc } = runScenario('day 60fps 960x540, opponent serve', rally, { videoWidth: 960, videoHeight: 540, fps: 60, noise: 3, seed: 8 });
    expect(acc.hitsFound).toBe(acc.hitsTotal);
    expect(max(acc.landingErrM)).toBeLessThan(0.5);
    expect(max(acc.speedErrPct)).toBeLessThan(5);
    const serve = res.shots[0];
    expect(serve).toMatchObject({ by: 'opponent', type: 'serve', playerShotNo: null });
    expect(res.shots[1]).toMatchObject({ by: 'self', isReturn: true, playerShotNo: 1 });
    expect(res.summary.opponentServeMeasured).toBe(serve.speedKmh != null ? 1 : 0);
    if (serve.speedKmh != null) expect(res.summary.opponentServeAvgKmh).toBe(serve.speedKmh);
  }, 120_000);

  it('without poses: hits from the trajectory only, no stroke types, no speeds', () => {
    const rally = standardRally();
    const { res, acc } = runScenario('day 30fps, no pose', rally, { videoWidth: 960, videoHeight: 540, fps: 30, noise: 3, noPose: true });
    expect(acc.hitsFound).toBeGreaterThanOrEqual(acc.hitsTotal - 1);
    // 種類はサーブ以外は出さない
    expect(res.shots.filter((s) => s.by === 'self' && s.type && s.type !== 'serve')).toHaveLength(0);
    expect(res.shots.filter((s) => s.speedKmh != null).length).toBe(0); // 打った位置（足元）が取れないので出さない
    expect(acc.extraHits).toBeLessThanOrEqual(2);
    expect(res.shots.find((s) => s.bounce && s.speedKmh == null)?.missing).toContainEqual({ field: 'speedKmh', reason: 'hit_unclear' });
  }, 120_000);
});
