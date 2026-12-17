/** 合成ラリーの通し（夜間：白っぽい球・長い露光でぶれる・照明のちらつき） */
import { describe, expect, it } from 'vitest';

import { max, runScenario, timeZ } from './fixtures/accuracy';
import { standardRally } from './fixtures/synthRally';

describe('rally pipeline, night', () => {
  it('30fps 960x540, whitish ball, 1/60s exposure, ±4% flicker', () => {
    const rally = standardRally();
    const { res, acc } = runScenario('night 30fps 960x540 (white ball, 1/60s, flicker 4%)', rally, {
      videoWidth: 960,
      videoHeight: 540,
      fps: 30,
      night: true,
      noise: 5,
      exposure: 1 / 60,
      flicker: 0.04,
      seed: 5,
    });
    expect(res.court.result.fit).not.toBeNull();
    expect(acc.hitsFound).toBeGreaterThanOrEqual(acc.hitsTotal - 1);
    expect(acc.extraHits).toBeLessThanOrEqual(1);
    expect(max(acc.landingErrM)).toBeLessThan(0.6);
    expect(acc.speedShown).toBeGreaterThanOrEqual(4);
    expect(max(acc.speedErrPct)).toBeLessThan(8);
    // 時刻の不確かさ（tSigma）が真のずれに対して小さく出すぎていない（品質チェック RA-3：下限 0.5 コマで較正）
    const z = timeZ(rally, res);
    expect(z.length).toBeGreaterThanOrEqual(12);
    expect(max(z)).toBeLessThan(2);
  }, 120_000);
});
