/**
 * 品質チェック第1回（ラリー分析）の対応：
 * - RA-1 球速は「打った人の相手側のコートに最初のバウンドが落ちた球」だけ。飛行時間の上限を超えたバウンドは結び付けない。
 * - RA-2 ラリーごとの品質（同じ側の打球が相手を挟まずに続く割合）。低品質のラリーは何球目・打球数・球速を出さない。
 * - RA-3 時刻の不確かさの下限（0.5 コマ）。RA-4 打球・バウンドの信頼度を球速の判定に使う。
 */
import { describe, expect, it } from 'vitest';

import { DEFAULT_RALLY_CONFIG, makeRallyConfig } from '../config';
import { applyH, homographyOfCamera, invertH } from '../geometry';
import { applyRallyQuality, computeShots, sameSidePairs } from '../metrics';
import { summarizeRally } from '../summary';
import type { BallTrack, BounceEvent, CourtFit, HitEvent, RallySegment, Shot, TrackPoint } from '../types';
import { defaultCamera, poseToLandmarks, skeleton } from './fixtures/synthRally';

const W = 960;
const H = 540;
const FPS = 30;
const cam = defaultCamera(W, H);
const Hc = homographyOfCamera(cam);
const court = { H: Hc, Hinv: invertH(Hc)!, confidence: 1, matchedLines: 9, reprojErrorPx: 0.5, lineAgreement: 1, source: 'auto' } as unknown as CourtFit;
const img = (x: number, y: number) => applyH(Hc, { x, y });

/** 手前の人の打球（足元 feet、コート座標 m） */
function nearHit(t: number, feet: { x: number; y: number }, confidence = 0.99, tSigma = 0.017): HitEvent {
  const pose = poseToLandmarks(cam, skeleton('near', feet, 'forehand', [feet.x + 0.8, feet.y + 0.3, 1], 'right'), W, H);
  return { kind: 'hit', frame: Math.round(t * FPS), t, tSigma, image: img(feet.x + 0.8, feet.y + 0.3), side: 'near', confidence, pose, wristDistRatio: 0.2 };
}
function bounce(t: number, at: { x: number; y: number }, confidence = 1): BounceEvent {
  return { kind: 'bounce', frame: Math.round(t * FPS), t, tSigma: 0.017, image: img(at.x, at.y), court: at, sigmaM: 0.1, residualPx: 0.5, confidence };
}
/** t0〜t1 のすべてのコマにボールが見えた軌跡 */
function trackOver(t0: number, t1: number, n = 400): BallTrack {
  const points: (TrackPoint | null)[] = new Array(n).fill(null);
  for (let f = Math.floor(t0 * FPS); f <= Math.ceil(t1 * FPS) && f < n; f++) points[f] = { frame: f, t: f / FPS, x: 100, y: 100, interpolated: false, score: 1 };
  return { points, segments: [] };
}
const ctx = { court, fps: FPS, width: W, height: H };

describe('speed gates (RA-1, RA-4)', () => {
  it('a correct near shot to the far court gets a speed', () => {
    const h = nearHit(1, { x: 0.5, y: -11 });
    const b = bounce(1.76, { x: 1, y: 8 });
    const { shots } = computeShots([h, b], trackOver(1, 1.8), [], ctx);
    expect(shots[0].speedKmh).not.toBeNull();
    expect(Math.abs(shots[0].speedKmh! - (Math.hypot(0.5, 19) / 0.76) * 3.6)).toBeLessThan(3);
  });

  it('a bounce taken for a hit, followed by a hit taken for the bounce (both on the near side) gives "—" (net)', () => {
    // 実データ v3-hr seq 9 の形：手前のバウンド（577コマ目）を打球、手前の打球（599.5コマ目）をバウンドと取り違えた
    const h = nearHit(19.23, { x: -1.5, y: -9.5 }, 0.99);
    const b = bounce(19.98, { x: -3.03, y: -3.32 });
    const { shots } = computeShots([h, b], trackOver(19.2, 20), [], ctx);
    expect(shots[0].speedKmh).toBeNull();
    expect(shots[0].missing).toContainEqual({ field: 'speedKmh', reason: 'net' });
    expect(shots[0].inCourt).toBe('net');
  });

  it('an opponent shot whose first bounce is on the far side gives "—" (net)', () => {
    const far: HitEvent = { ...nearHit(1, { x: 0, y: 11 }), side: 'far', image: img(0, 11) };
    const b = bounce(1.8, { x: 0, y: 4 });
    const { shots } = computeShots([far, b], trackOver(1, 1.8), [], ctx);
    expect(shots[0].by).toBe('opponent');
    expect(shots[0].speedKmh).toBeNull();
    expect(shots[0].missing).toContainEqual({ field: 'speedKmh', reason: 'net' });
  });

  it('does not link a bounce later than maxFlightSec as the first bounce', () => {
    const h = nearHit(1, { x: 0.5, y: -11 });
    const late = bounce(1 + DEFAULT_RALLY_CONFIG.rally.maxFlightSec + 0.5, { x: 1, y: 8 });
    const { shots } = computeShots([h, late], trackOver(1, 5), [], ctx);
    expect(shots[0].bounce).toBeNull();
    expect(shots[0].speedKmh).toBeNull();
    expect(shots[0].missing).toContainEqual({ field: 'speedKmh', reason: 'bounce_not_seen' });
  });

  it('a hit or bounce below the confidence threshold gives "—" (low_confidence)', () => {
    const b = bounce(1.76, { x: 1, y: 8 });
    const low = computeShots([nearHit(1, { x: 0.5, y: -11 }, 0.488), b], trackOver(1, 1.8), [], ctx).shots[0];
    expect(low.speedKmh).toBeNull();
    expect(low.missing).toContainEqual({ field: 'speedKmh', reason: 'low_confidence' });
    const lowB = computeShots([nearHit(1, { x: 0.5, y: -11 }), bounce(1.76, { x: 1, y: 8 }, 0.4)], trackOver(1, 1.8), [], ctx).shots[0];
    expect(lowB.missing).toContainEqual({ field: 'speedKmh', reason: 'low_confidence' });
  });

  it('the time gate works with realistic time uncertainty (short flights at 30fps)', () => {
    // 0.5 コマの下限が両端にあると、30fps で 0.24 秒未満の飛行は 10% を超える
    const s = Math.max(0.5 / FPS, 0.004);
    const h = nearHit(1, { x: 0.5, y: -6 }, 0.99, s);
    const b: BounceEvent = { ...bounce(1.2, { x: 0.5, y: 0.5 }), tSigma: s };
    const cfg = makeRallyConfig({ speed: { distanceRangeM: [1, 30], minTrackedPoints: { fps30: 2, fps60: 2 } } });
    const { shots } = computeShots([h, b], trackOver(1, 1.2), [], { ...ctx, config: cfg });
    expect(shots[0].missing).toContainEqual({ field: 'speedKmh', reason: 'flight_too_short' });
  });
});

const base = (o: Partial<Shot>): Shot =>
  ({
    seq: 1, rally: 1, orderInRally: 1, by: 'self', playerShotNo: 1, t: 0, bounceT: null, flightSec: null, type: 'forehand', isReturn: false,
    hitPos: null, bounce: { x: 1, y: 8 }, speedKmh: 80, speedConfidence: 'high', course: 'cross', deep: true, inCourt: 'in', missing: [], detail: {} as Shot['detail'],
    ...o,
  }) as Shot;

/** by の並び（'s' 自分・'o' 相手）からラリー r の球を作る。着地点は受ける側のコート（自分の球は奥、相手の球は手前） */
function rallyOf(r: number, pattern: string, t0: number): Shot[] {
  return [...pattern].map((c, i) =>
    base({ rally: r, by: c === 's' ? 'self' : 'opponent', t: t0 + i, orderInRally: i + 1, playerShotNo: c === 's' ? 99 : null, type: c === 's' ? 'forehand' : null, bounce: { x: 1, y: c === 's' ? 8 : -8 } }),
  );
}
function segs(shots: Shot[]): RallySegment[] {
  const out: RallySegment[] = [];
  for (const s of shots) {
    const last = out[out.length - 1];
    if (!last || last.index !== s.rally) out.push({ index: s.rally, start: s.t, end: s.t, shotCount: 1 });
    else {
      last.end = s.t;
      last.shotCount++;
    }
  }
  return out;
}

describe('rally quality (RA-2)', () => {
  it('counts same-side pairs within a rally', () => {
    const shots = rallyOf(1, 'sosssos', 0);
    expect(sameSidePairs(shots, 1)).toEqual({ same: 2, pairs: 6 });
  });

  it('marks a rally with > 25% same-side pairs as low quality: no shot number, type, speed, course, deep; landings kept', () => {
    const shots = [...rallyOf(1, 'soso', 0), ...rallyOf(2, 'sssos', 10), ...rallyOf(3, 'sos', 20)].map((s, i) => ({ ...s, seq: i + 1 }));
    const q = applyRallyQuality(shots, segs(shots));
    expect(q.rallies.map((r) => r.quality)).toEqual(['ok', 'low', 'ok']);
    expect(q.rallies[1].sameSideRatio).toBe(0.5);
    const low = q.shots.filter((s) => s.rally === 2);
    for (const s of low) {
      expect(s.lowQuality).toBe(true);
      expect(s).toMatchObject({ playerShotNo: null, type: null, speedKmh: null, course: null, deep: null });
      expect(s.bounce).not.toBeNull();
      expect(s.missing).toContainEqual({ field: 'speedKmh', reason: 'rally_unreliable' });
    }
    // 何球目は確かなラリーの自分の打球だけで数え直す
    expect(q.shots.filter((s) => s.by === 'self' && !s.lowQuality).map((s) => s.playerShotNo)).toEqual([1, 2, 3, 4]);
    // まとめには入れない
    const sm = summarizeRally(q.shots, q.rallies);
    expect(sm.selfShots).toBe(4);
    expect(sm.rallyCount).toBe(2);
    expect(sm.speed.measured).toBe(4);
    expect(sm.recent.map((r) => r.playerShotNo)).toEqual([1, 2, 3, 4]);
    expect(sm.lowQuality).toEqual({ rallies: 1, landings: 4 });
  });

  it('in an ok rally, a hit that follows a same-side hit is "hit_unclear" (no speed/type/course), but keeps its number', () => {
    const shots = rallyOf(1, 'sosossoso', 0).map((s, i) => ({ ...s, seq: i + 1 }));
    const q = applyRallyQuality(shots, segs(shots));
    expect(q.rallies[0].quality).toBe('ok');
    const s6 = q.shots[5];
    expect(s6).toMatchObject({ speedKmh: null, type: null, course: null, deep: null, playerShotNo: 4 });
    expect(s6.missing).toContainEqual({ field: 'speedKmh', reason: 'hit_unclear' });
    expect(q.shots[4].speedKmh).toBe(80);
  });

  it('a clean alternating rally is untouched', () => {
    const shots = rallyOf(1, 'sososo', 0);
    const q = applyRallyQuality(shots, segs(shots));
    expect(q.rallies[0]).toMatchObject({ quality: 'ok', sameSideRatio: 0 });
    expect(q.shots.every((s) => !s.lowQuality && (s.by === 'opponent' || s.speedKmh === 80))).toBe(true);
  });
});
