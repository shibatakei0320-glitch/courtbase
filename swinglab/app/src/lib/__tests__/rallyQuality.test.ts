/** 品質チェック第1回（ラリー分析）の画面側：低品質のラリーの表示、前の版の記録の見直し、試験中の出し分け */
import { describe, expect, it } from 'vitest';

import { rally as copy } from '../../copy/ja';
import { applyRallyQuality, summarizeRally, type RallySegment, type Shot } from '../../rally';
import { rallyAvailable, rallyFlagsFrom, rallyIsTrial, rallyShareAllowed } from '../features';
import { allRalliesLow, homeRowText, hudAt, lowQualityRallyCount, rallySharePayload, shotRow, upgradeCore } from '../rallyView';

const base = (o: Partial<Shot>): Shot =>
  ({
    seq: 1, rally: 1, orderInRally: 1, by: 'self', playerShotNo: 1, t: 0, bounceT: 0.5, flightSec: 0.5, type: 'forehand', isReturn: false,
    hitPos: { x: 1, y: -11 }, bounce: { x: 1, y: 8 }, speedKmh: 80, speedConfidence: 'high', course: 'cross', deep: true, inCourt: 'in', missing: [],
    detail: { hitFrame: 0 } as Shot['detail'],
    ...o,
  }) as Shot;

function build(patterns: string[]): { shots: Shot[]; rallies: RallySegment[] } {
  const shots: Shot[] = [];
  const rallies: RallySegment[] = [];
  let t = 0;
  patterns.forEach((p, r) => {
    const start = t;
    [...p].forEach((c, i) => {
      shots.push(base({ seq: shots.length + 1, rally: r + 1, orderInRally: i + 1, by: c === 's' ? 'self' : 'opponent', t, bounceT: t + 0.5, playerShotNo: c === 's' ? 1 : null }));
      t += 1;
    });
    rallies.push({ index: r + 1, start, end: t, shotCount: p.length });
    t += 5;
  });
  return applyRallyQuality(shots, rallies);
}

describe('low-quality rallies on screen', () => {
  const q = build(['soso', 'sssos']);
  const core = { ...q, summary: summarizeRally(q.shots, q.rallies) };

  it('HUD: in a low-quality rally the shot number, speed, type and course are not shown; landings are "reference"', () => {
    const t = q.shots.find((s) => s.rally === 2)!.t + 0.6;
    const m = hudAt(core, t);
    expect(m.lowQuality).toBe(true);
    expect(m.current?.playerShotNo).toBeNull();
    expect(m.current?.speedKmh).toBeNull();
    expect(m.a11y).toContain(copy.quality.hudShort);
    expect(m.landings.some((l) => l.reference)).toBe(true);
    // 直近5球は番号のある（確かなラリーの）球だけ
    expect(m.recent.filter((r) => r.kind === 'shot').map((r) => (r.kind === 'shot' ? r.playerShotNo : 0))).toEqual([1, 2]);
    expect(hudAt(core, 0.6).lowQuality).toBe(false);
  });

  it('list rows and counts', () => {
    const low = q.shots.find((s) => s.lowQuality && s.by === 'self')!;
    expect(shotRow(low).title).toBe(copy.quality.rowTitle);
    expect(shotRow(low).speedReason).toBe('rally_unreliable');
    expect(lowQualityRallyCount(q.shots)).toBe(1);
    expect(allRalliesLow(q.shots)).toBe(false);
    const all = build(['sss']);
    expect(allRalliesLow(all.shots)).toBe(true);
    const sm = summarizeRally(all.shots, all.rallies);
    expect(sm.selfShots).toBe(0);
    expect(homeRowText(sm)).toBe(copy.quality.homeRow);
  });

  it('share payload keeps the low-quality flag (shots and rallies), and no values for those shots', () => {
    const p = rallySharePayload({ engineVersion: 'rally-0.2.0', fps: 30, court: { source: 'auto', type: 'singles', corners: null, excludedRanges: [] }, ...core });
    const low = p.shots.filter((s) => s.lowQuality);
    expect(low.length).toBe(5);
    expect(low.every((s) => s.speedKmh == null && s.playerShotNo == null && s.type == null)).toBe(true);
    expect(p.rallies.map((r) => r.quality)).toEqual([undefined, 'low']);
    expect(p.summary.selfShots).toBe(2);
  });

  it('records saved by the previous engine are re-checked: wrong-side speeds become "—" and rally quality is applied', () => {
    const shots = [
      base({ seq: 1, by: 'self', t: 0, bounce: { x: -3, y: -3.3 }, speedKmh: 42 }), // 実データの取り違え（手前に落ちた）
      base({ seq: 2, by: 'opponent', t: 1, playerShotNo: null, bounce: { x: 0, y: -8 }, speedKmh: 70 }),
      base({ seq: 3, by: 'self', t: 2, playerShotNo: 2, speedKmh: 90 }),
    ];
    const rallies: RallySegment[] = [{ index: 1, start: 0, end: 3, shotCount: 3 }];
    const old = { engineVersion: 'rally-0.1.0', rallies, shots, summary: summarizeRally(shots, [{ index: 1, start: 0, end: 3, shotCount: 3 }]) };
    const up = upgradeCore(old);
    expect(up.shots[0].speedKmh).toBeNull();
    expect(up.shots[0].missing).toContainEqual({ field: 'speedKmh', reason: 'net' });
    expect(up.shots[1].speedKmh).toBe(70);
    expect(up.rallies[0].quality).toBe('ok');
    expect(up.summary.speed.measured).toBe(1);
    expect(upgradeCore(up)).toBe(up);
  });
});

describe('rally feature flag (CEO decision: staff-only trial)', () => {
  it('defaults to staff only; members, guests and juniors do not get rally analysis', () => {
    const f = rallyFlagsFrom({});
    expect(f).toEqual({ audience: 'staff', staffSend: true });
    expect(rallyAvailable('staff', f)).toBe(true);
    expect(rallyAvailable('member', f)).toBe(false);
    expect(rallyAvailable('guest', f)).toBe(false);
    expect(rallyIsTrial(f)).toBe(true);
    // 共有：スタッフ→会員だけ（会員→コーチは開けるまで止める）
    expect(rallyShareAllowed('staff', f)).toBe(true);
    expect(rallyShareAllowed('member', f)).toBe(false);
  });

  it('can be opened to members, and staff sending can be turned off, without code changes', () => {
    const open = rallyFlagsFrom({ audience: 'all' });
    expect(rallyAvailable('member', open)).toBe(true);
    expect(rallyShareAllowed('member', open)).toBe(true);
    expect(rallyIsTrial(open)).toBe(false);
    expect(rallyShareAllowed('staff', rallyFlagsFrom({ staffSend: 'off' }))).toBe(false);
  });
});
