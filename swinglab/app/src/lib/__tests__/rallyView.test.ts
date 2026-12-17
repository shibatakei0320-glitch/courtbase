import { describe, expect, it } from 'vitest';

import { rally as copy } from '../../copy/ja';
import { DEFAULT_RALLY_CONFIG, summarizeRally, type MissingReason, type RallyEngineResult, type Shot } from '../../rally';
import { isWipedKey } from '../../storage/wipeKeys';
import {
  ballAt,
  coreOf,
  cornersShapeOk,
  doublesToSingles,
  homeRowText,
  hudAt,
  jumpTimeOf,
  MISSING_REASON_TEXT,
  neighborShot,
  rallyOutcome,
  rallySharePayload,
  shotAtTime,
  shotChip,
  shotFromShared,
  shotRow,
  shotTypeText,
  speedText,
  swingClipRange,
  trailSegments,
  type TrailPoint,
} from '../rallyView';

let seq = 0;
function shot(p: Partial<Shot> & Pick<Shot, 'by' | 't'>): Shot {
  seq++;
  return {
    seq,
    rally: 1,
    orderInRally: seq,
    playerShotNo: null,
    bounceT: p.t + 0.8,
    flightSec: 0.8,
    type: null,
    isReturn: false,
    hitPos: { x: 0, y: p.by === 'self' ? -12 : 12 },
    bounce: { x: 1, y: p.by === 'self' ? 9 : -6 },
    speedKmh: 80,
    speedConfidence: 'high',
    course: null,
    deep: null,
    inCourt: 'in',
    missing: [],
    detail: {
      side: p.by === 'self' ? 'near' : 'far',
      hitFrame: Math.round(p.t * 30),
      hitImage: { x: 300, y: 300 },
      bounceImage: { x: 320, y: 120 },
      distanceM: 18,
      hitSigmaM: 0.2,
      bounceSigmaM: 0.2,
      flightSigmaSec: 0.01,
      relError: 0.02,
      trackedPoints: 20,
      expectedPoints: 24,
      hitConfidence: 0.9,
      bounceConfidence: 0.9,
      typeConfidence: 0.8,
      rawSpeedKmh: 80,
    },
    ...p,
  };
}

/** 相手のサーブ → 自分のリターン（フォア・クロス・深い）→ 相手 → 自分（片手バック・球速なし）→ 相手 → 自分（両手バック・センター・浅い） */
function sample(): { shots: Shot[]; rallies: { index: number; start: number; end: number; shotCount: number }[] } {
  seq = 0;
  const shots = [
    shot({ by: 'opponent', t: 1.0, type: 'serve', speedKmh: 95, flightSec: 0.7, bounceT: 1.7 }),
    shot({ by: 'self', t: 2.2, playerShotNo: 1, type: 'forehand', isReturn: true, course: 'cross', deep: true, speedKmh: 62, bounce: { x: -2, y: 9.5 } }),
    shot({ by: 'opponent', t: 3.6 }),
    shot({
      by: 'self',
      t: 5.0,
      playerShotNo: 2,
      type: 'backhand_one',
      course: 'straight',
      deep: true,
      speedKmh: null,
      speedConfidence: null,
      missing: [{ field: 'speedKmh', reason: 'flight_too_short' }],
      bounce: { x: 3, y: 10.5 },
    }),
    shot({ by: 'opponent', t: 6.4 }),
    shot({ by: 'self', t: 7.8, playerShotNo: 3, type: 'backhand_two', course: 'center', deep: false, speedKmh: 70, bounce: { x: 0, y: 4 } }),
  ];
  return { shots, rallies: [{ index: 1, start: 1, end: 9, shotCount: 6 }] };
}

describe('文言の理由コードとエンジンの理由コード', () => {
  it('エンジンの MissingReason すべてに文言がある', () => {
    const engine: MissingReason[] = [
      'bounce_not_seen',
      'out_of_frame',
      'hit_unclear',
      'volley',
      'camera_moved',
      'low_confidence',
      'flight_too_short',
      'type_unclear',
      'center_hit',
      'no_court',
      'few_track_points',
      'out_of_range',
    ];
    for (const r of engine) {
      expect(MISSING_REASON_TEXT[r]).toBeTruthy();
      expect(copy.missingReasonShort[r]).toBeTruthy();
    }
  });
});

describe('HUD（再生位置に同期）', () => {
  it('最初の自分の打球より前は「—」・0/0球、相手のサーブの札が出る', () => {
    const c = sample();
    const m = hudAt(c, 1.5);
    expect(m.current).toBeNull();
    expect(m.opponent?.label).toBe('相手（サーブ）');
    expect(m.opponent?.speed).toBe('約95km/h');
    expect(m.opponent?.flight).toBe('バウンドまで 0.70秒');
    expect(m.deep).toEqual({ count: 0, of: 0 });
    expect(m.a11y).toBe(copy.s24.beforeFirst);
  });

  it('次の自分の打球まで直前の自分の打球を表示する。相手の打球の後は札が出る', () => {
    const c = sample();
    const m = hudAt(c, 4.0);
    expect(m.current?.playerShotNo).toBe(1);
    expect(shotTypeText(m.current!)).toBe('リターン（フォア）');
    expect(m.opponent).not.toBeNull();
    expect(m.opponent?.label).toBe('相手');
    expect(m.deep).toEqual({ count: 1, of: 1 });
  });

  it('直近5球：測れない球（—）・今の球・まだ打っていない球を分ける', () => {
    const c = sample();
    const m = hudAt(c, 5.5);
    expect(m.current?.playerShotNo).toBe(2);
    expect(m.recent[0]).toMatchObject({ kind: 'shot', playerShotNo: 1, speedKmh: 62, current: false });
    expect(m.recent[1]).toMatchObject({ kind: 'shot', playerShotNo: 2, speedKmh: null, current: true });
    expect(m.recent[2]).toEqual({ kind: 'future', playerShotNo: 3 });
    expect(m.recent[3]).toEqual({ kind: 'empty' });
    expect(m.recent).toHaveLength(5);
  });

  it('着地点はバウンドの後に出す。深い球の値は summarizeRally と一致する', () => {
    const c = sample();
    const before = hudAt(c, 5.2);
    expect(before.landings.map((l) => l.playerShotNo)).toEqual([1]);
    const after = hudAt(c, 6.0);
    expect(after.landings.map((l) => [l.playerShotNo, l.current])).toEqual([
      [1, false],
      [2, true],
    ]);
    const end = hudAt(c, 99);
    const sm = summarizeRally(c.shots, c.rallies, DEFAULT_RALLY_CONFIG);
    expect(end.deep).toEqual({ count: sm.deep.count, of: sm.deep.of });
    expect(end.deep).toEqual({ count: 2, of: 3 });
  });
});

describe('前の球・次の球', () => {
  it('自分の球だけ／相手を含む', () => {
    const c = sample();
    expect(neighborShot(c.shots, 0, 1, 'self')?.playerShotNo).toBe(1);
    expect(neighborShot(c.shots, 0, 1, 'all')?.by).toBe('opponent');
    const at2 = jumpTimeOf(c.shots[3]);
    expect(neighborShot(c.shots, at2, 1, 'self')?.playerShotNo).toBe(3);
    expect(neighborShot(c.shots, at2, -1, 'self')?.playerShotNo).toBe(1);
    expect(neighborShot(c.shots, 100, 1, 'self')).toBeNull();
  });
});

describe('軌跡', () => {
  it('見えた点は実線、補間した点は点線に分け、区切りの点でつなぐ', () => {
    const trail: TrailPoint[] = [
      [10, 0.1, 0.5, 0],
      [11, 0.12, 0.48, 0],
      [12, 0.14, 0.46, 1],
      [13, 0.16, 0.44, 1],
      [14, 0.18, 0.42, 0],
      [15, 0.2, 0.4, 0],
    ];
    const segs = trailSegments(trail, 10, 15, 30);
    expect(segs.map((s) => s.solid)).toEqual([true, false, true]);
    expect(segs[1].pts[0]).toEqual([0.12, 0.48]);
    expect(ballAt(trail, 15)).toEqual([0.2, 0.4]);
    expect(ballAt(trail, 30)).toBeNull();
  });
});

describe('球ごとの行・表示', () => {
  it('「—」の球には理由が付く。球速は「約」をつけて整数', () => {
    const c = sample();
    const r = shotRow(c.shots[3]);
    expect(r.speed).toBe('—');
    expect(r.speedReason).toBe('flight_too_short');
    expect(speedText(64.6)).toBe('約65km/h');
    expect(shotRow(c.shots[1]).title).toBe('リターン（フォア） · クロス');
  });
  it('一覧の行（S02）', () => {
    expect(homeRowText({ selfShots: 12, deep: { count: 6, of: 10, ratio: 0.6 } })).toBe('自分の打球 12球・深い球 6/10球');
    expect(homeRowText({ selfShots: 3, deep: { count: 0, of: 0, ratio: null } })).toBe('自分の打球 3球・深い球 —');
  });
});

describe('共有（rally-spec §6.3）', () => {
  it('動画・画面の座標・軌跡・エンジンの内部の値を送らない', () => {
    const c = sample();
    const core = {
      engineVersion: 'rally-0.1.0',
      fps: 60,
      court: { source: 'auto' as const, type: 'singles' as const, corners: [[0.2, 0.9]] as [number, number][], excludedRanges: [] },
      rallies: c.rallies,
      shots: c.shots,
      summary: summarizeRally(c.shots, c.rallies),
    };
    const p = rallySharePayload(core);
    const json = JSON.stringify(p);
    expect(json).not.toContain('corners');
    expect(json).not.toContain('detail');
    expect(json).not.toContain('trail');
    expect(json).not.toContain('bounceT');
    expect(p.shots).toHaveLength(6);
    expect(p.court).toEqual({ source: 'auto', type: 'singles' });
  });

  it('受け取った側で計算し直したまとめが、送った側と一致する（S26 = S28）', () => {
    const c = sample();
    const sm = summarizeRally(c.shots, c.rallies);
    const p = rallySharePayload({ engineVersion: 'x', fps: 30, court: { source: 'auto', type: 'singles', corners: null, excludedRanges: [] }, rallies: c.rallies, shots: c.shots, summary: sm });
    const again = summarizeRally(p.shots.map(shotFromShared), p.rallies);
    expect(again.deep).toEqual(sm.deep);
    expect(again.speed).toEqual(sm.speed);
    expect(again.course).toEqual(sm.course);
    expect(again.selfShots).toBe(p.summary.selfShots);
    expect(again.opponentServeAvgKmh).toBe(p.summary.opponentServeAvgKmh);
  });

  it('コメントの球のチップ', () => {
    const c = sample();
    const p = rallySharePayload({ engineVersion: 'x', fps: 30, court: { source: 'auto', type: 'singles', corners: null, excludedRanges: [] }, rallies: c.rallies, shots: c.shots, summary: summarizeRally(c.shots, c.rallies) });
    expect(shotChip(shotAtTime(p.shots, 5.0)!)).toBe('2球目');
    expect(shotChip(shotAtTime(p.shots, 3.6)!)).toBe('ラリー1の3本目（相手）');
    expect(shotAtTime(p.shots, 4.0)).toBeNull();
  });
});

describe('スイング解析への連携・四隅・結果の判定', () => {
  it('打点の前1.5秒〜後1.0秒を元の動画の秒で', () => {
    expect(swingClipRange(5, 10, 60)).toEqual({ start: 13.5, end: 16 });
    expect(swingClipRange(0.5, 0, 60)).toEqual({ start: 0, end: 1.5 });
  });

  it('四隅の形（順番の誤り・交差を拒む）とダブルス→シングルス', () => {
    const ok = [
      { x: 0.2, y: 0.9 },
      { x: 0.8, y: 0.9 },
      { x: 0.62, y: 0.3 },
      { x: 0.38, y: 0.3 },
    ];
    expect(cornersShapeOk(ok)).toBe(true);
    expect(cornersShapeOk([ok[1], ok[0], ok[2], ok[3]])).toBe(false);
    expect(cornersShapeOk([ok[0], ok[1], ok[3], ok[2]])).toBe(false);
    const s = doublesToSingles(ok);
    expect(s[0].x).toBeGreaterThan(0.2);
    expect(s[1].x).toBeLessThan(0.8);
    expect(cornersShapeOk(s)).toBe(true);
  });

  it('コートなし・カメラが動いた・打球なし', () => {
    const base = { shots: [] as Shot[], track: { points: Array.from({ length: 100 }, (_, i) => ({ frame: i, t: i / 30, x: 1, y: 1, interpolated: false, score: 1 })), segments: [] } };
    const noCourt = { ...base, court: { result: { fit: null, reason: 'too_few_lines' as const }, corners: null, excludedRanges: [] } } as unknown as RallyEngineResult;
    expect(rallyOutcome(noCourt, 30)).toEqual({ ok: false, code: 'courtNotFound', reason: 'too_few_lines' });
    const fit = { source: 'auto' } as unknown;
    const moved = { ...base, court: { result: { fit }, corners: null, excludedRanges: [{ start: 0, end: 20, reason: 'camera_moved' }] } } as unknown as RallyEngineResult;
    expect(rallyOutcome(moved, 30)).toEqual({ ok: false, code: 'cameraMovedTooMuch' });
    const empty = { ...base, court: { result: { fit }, corners: null, excludedRanges: [] } } as unknown as RallyEngineResult;
    expect(rallyOutcome(empty, 30)).toEqual({ ok: false, code: 'noRally' });
  });

  it('保存する形：軌跡は正規化座標で、見えなかったコマは入れない', () => {
    const c = sample();
    const res = {
      engineVersion: 'rally-0.1.0',
      fps: 30,
      width: 640,
      height: 360,
      court: { result: { fit: { source: 'auto' } }, corners: null, excludedRanges: [] },
      rallies: c.rallies,
      shots: c.shots,
      summary: summarizeRally(c.shots, c.rallies),
      track: { points: [null, { frame: 1, t: 1 / 30, x: 320, y: 180, interpolated: true, score: 0 }], segments: [] },
      events: [],
    } as unknown as RallyEngineResult;
    expect(coreOf(res).trail).toEqual([[1, 0.5, 0.5, 1]]);
  });
});

describe('「SwingLabのデータを削除」', () => {
  it('ラリー分析（rally-*・rally-index）も消す', () => {
    for (const k of ['rally-index.json', 'rally-abc123.json', 'rally-index']) expect(isWipedKey(k)).toBe(true);
  });
});
