/** 合成ラリーの通し（カメラが動く：手持ちのパン・ズーム・ゆれ）。コートを毎コマ追跡して数値を出す */
import { describe, expect, it } from 'vitest';

import { COURT } from '../config';
import { max, mean, runScenario } from './fixtures/accuracy';
import { defaultCamera, standardRally } from './fixtures/synthRally';

describe('rally pipeline, moving camera', () => {
  it('pan ±15%, zoom ±10%, handheld shake: court is followed, landings and speeds stay accurate', () => {
    const rally = standardRally();
    const { res, acc } = runScenario('day 30fps pan15% zoom10% shake', rally, {
      videoWidth: 960,
      videoHeight: 540,
      fps: 30,
      noise: 3,
      motion: { panFrac: 0.15, zoomFrac: 0.1, shakeDeg: 0.3, periodSec: 6 },
      seed: 31,
    });
    expect(res.court.result.fit?.source).toBe('auto');
    expect(res.camera).toBeDefined();
    expect(res.camera!.maxMovePx).toBeGreaterThan(60); // 実際に動いている
    expect(res.camera!.lostSec).toBeLessThan(0.2);
    expect(res.court.excludedRanges).toHaveLength(0);
    expect(acc.hitsFound).toBeGreaterThanOrEqual(acc.hitsTotal - 1);
    expect(acc.extraHits).toBeLessThanOrEqual(1);
    expect(mean(acc.landingErrM)).toBeLessThan(0.15);
    expect(max(acc.landingErrM)).toBeLessThan(0.6);
    expect(acc.speedShown).toBeGreaterThanOrEqual(5);
    expect(mean(acc.speedErrPct)).toBeLessThan(3);
    expect(max(acc.speedErrPct)).toBeLessThan(8);
  }, 180_000);

  it('edited video with a cut to another camera position: a new segment is started and analysed with its own court', () => {
    const rally = standardRally();
    const W = 960;
    const H = 540;
    const base = defaultCamera(W, H, { eye: [3.6, -COURT.halfLength - 7, 3.4], target: [0.4, 1.5, 0] });
    const cam2 = { ...base, f: base.f * 1.12 };
    const { res, acc } = runScenario('day 30fps cut at 5.3s (camera 3.6m aside, zoom 12%)', rally, {
      videoWidth: W,
      videoHeight: H,
      fps: 30,
      noise: 3,
      cut: { atSec: 5.3, camera: cam2 },
      seed: 41,
    });
    expect(res.camera?.segments).toHaveLength(2);
    expect(res.camera!.segments![1].start).toBeGreaterThanOrEqual(5.3);
    expect(res.camera!.segments![1].start).toBeLessThan(5.5);
    expect(res.camera!.lostSec).toBeLessThan(0.2);
    expect(acc.hitsFound).toBeGreaterThanOrEqual(acc.hitsTotal - 2);
    expect(acc.extraHits).toBeLessThanOrEqual(1);
    expect(mean(acc.landingErrM)).toBeLessThan(0.15);
    expect(max(acc.landingErrM)).toBeLessThan(0.6);
    expect(acc.speedShown).toBeGreaterThanOrEqual(4);
    expect(mean(acc.speedErrPct)).toBeLessThan(3);
    expect(max(acc.speedErrPct)).toBeLessThan(8);
    // カットの前後で同じ打球の番号が重ならない
    const seqs = res.shots.map((s) => s.seq);
    expect(new Set(seqs).size).toBe(seqs.length);
  }, 180_000);
});
