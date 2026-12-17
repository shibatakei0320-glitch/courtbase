/** 合成ラリーの通し（日中）。WebView と同じフレーム処理 → 追跡 → 打球・バウンド → 数値 → まとめ */
import { describe, expect, it } from 'vitest';

import { max, mean, runScenario, timeZ } from './fixtures/accuracy';
import { standardRally } from './fixtures/synthRally';

describe('rally pipeline, day', () => {
  it('30fps 960x540: all hits, landings < 0.5m, speed error < 5%', () => {
    const rally = standardRally();
    const { res, acc } = runScenario('day 30fps 960x540', rally, { videoWidth: 960, videoHeight: 540, fps: 30, noise: 3 });
    expect(res.court.result.fit?.source).toBe('auto');
    expect(acc.hitsFound).toBe(acc.hitsTotal);
    expect(acc.extraHits).toBe(0);
    expect(acc.sideCorrect).toBe(acc.hitsFound);
    expect(max(acc.landingErrM)).toBeLessThan(0.5);
    expect(acc.speedShown).toBeGreaterThanOrEqual(6);
    expect(max(acc.speedErrPct)).toBeLessThan(5);
    expect(mean(acc.hitTimeErrMs)).toBeLessThan(20);
    expect(acc.strokeCorrect).toBe(acc.strokeShown);
    expect(acc.strokeShown).toBeGreaterThanOrEqual(3);

    // 数え方（rally-spec §4.1）：何球目は自分の打球だけ、ラリーの中の順番は相手も含む
    const self = res.shots.filter((s) => s.by === 'self');
    expect(self.map((s) => s.playerShotNo)).toEqual([1, 2, 3, 4]);
    expect(res.shots.map((s) => s.orderInRally)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(res.shots[0].type).toBe('serve');
    expect(res.shots[0].deep).toBeNull(); // サーブは深い球の対象外
    // 着地点の真値で決まる種類・コース・深い球
    const byNo = (n: number) => self.find((s) => s.playerShotNo === n)!;
    expect(byNo(2)).toMatchObject({ type: 'forehand', course: 'cross', deep: true, inCourt: 'in' });
    expect(byNo(3)).toMatchObject({ type: 'backhand_two', course: 'cross', deep: false });
    expect(byNo(4)).toMatchObject({ type: 'backhand_one', course: 'center', deep: true });
    // まとめ
    const sm = res.summary;
    expect(sm.selfShots).toBe(4);
    expect(sm.opponentShots).toBe(4);
    expect(sm.deep).toMatchObject({ count: 2, of: 3 });
    expect(sm.recent.map((r) => r.playerShotNo)).toEqual([1, 2, 3, 4]);
    expect(sm.rallyCount).toBe(1);
    expect(sm.longestRally).toBe(8);
    // 時刻の不確かさ（tSigma）が真のずれに対して小さく出すぎていない（品質チェック RA-3：下限 0.5 コマで較正）
    const z = timeZ(rally, res);
    expect(z.length).toBeGreaterThanOrEqual(12);
    expect(max(z)).toBeLessThan(2);
  }, 120_000);
});
