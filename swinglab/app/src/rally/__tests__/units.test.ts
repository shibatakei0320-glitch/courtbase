import { describe, expect, it } from 'vitest';

import { detectBallCandidates } from '../ball';
import { fitBallistic, hitBetweenBounces, positionAt, project, projectionMatrix } from '../ballistic';
import { byFps, DEFAULT_RALLY_CONFIG, makeRallyConfig } from '../config';
import { combineCourtSamples } from '../court';
import { applyH, homographyOfCamera, scaleH } from '../geometry';
import { courseOf, inCourtOf } from '../metrics';
import { mergeFarPoses } from '../web/frameProcessor';
import { summarizeRally } from '../summary';
import { trackBall } from '../track';
import type { RallyFrame, RgbaImage, Shot, TrackPoint } from '../types';
import { defaultCamera, rng } from './fixtures/synthRally';

function plain(W: number, H: number, rgb: [number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([...rgb, 255], i * 4);
  return { width: W, height: H, data };
}
function dot(img: RgbaImage, x: number, y: number, r: number, rgb: [number, number, number]): RgbaImage {
  const out = { ...img, data: new Uint8ClampedArray(img.data) };
  for (let yy = Math.floor(y - r - 1); yy <= y + r + 1; yy++)
    for (let xx = Math.floor(x - r - 1); xx <= x + r + 1; xx++) {
      let cov = 0;
      for (let s = 0; s < 16; s++) if ((xx + ((s % 4) + 0.5) / 4 - 0.5 - x) ** 2 + (yy + (Math.floor(s / 4) + 0.5) / 4 - 0.5 - y) ** 2 <= r * r) cov++;
      const a = cov / 16;
      const p = (yy * img.width + xx) * 4;
      for (let c = 0; c < 3; c++) out.data[p + c] = out.data[p + c] * (1 - a) + rgb[c] * a;
    }
  return out;
}

describe('ball candidates', () => {
  const bg = plain(200, 120, [50, 95, 160]);
  const yellow: [number, number, number] = [212, 232, 62];

  it('finds a moving yellow ball at sub-pixel accuracy, also a 1px far ball through max-pool', () => {
    // 200px幅では maxArea≈21px² のため r≤2
    for (const r of [1.8, 0.7]) {
      const a = dot(bg, 50, 60, r, yellow);
      const b = dot(bg, 60, 58.4, r, yellow);
      const c = dot(bg, 70, 57, r, yellow);
      const cands = detectBallCandidates(a, b, c, { pool: 2 });
      expect(cands.length).toBeGreaterThanOrEqual(1);
      expect(Math.hypot(cands[0].x - 60, cands[0].y - 58.4)).toBeLessThan(0.35);
      expect(cands[0].score).toBeGreaterThan(0.5);
    }
  });

  it('accepts a whitish ball (night) but with a lower score than yellow; ignores a static dot', () => {
    const white: [number, number, number] = [228, 234, 200];
    const cands = detectBallCandidates(dot(bg, 50, 60, 2, white), dot(bg, 60, 60, 2, white), dot(bg, 70, 60, 2, white));
    expect(cands.length).toBe(1);
    expect(cands[0].score).toBeLessThan(0.9);
    const still = dot(bg, 100, 100, 2, yellow);
    expect(detectBallCandidates(still, still, still)).toHaveLength(0);
  });

  it('weakens candidates inside a person (pose bounding box)', () => {
    const a = dot(bg, 50, 60, 2, yellow);
    const b = dot(bg, 60, 60, 2, yellow);
    const c = dot(bg, 70, 60, 2, yellow);
    const person = Array.from({ length: 33 }, (_, i) => ({ x: (55 + (i % 3) * 5) / 200, y: (40 + (i % 5) * 10) / 120, z: 0, visibility: 0.9 }));
    const free = detectBallCandidates(a, b, c)[0].score;
    const inside = detectBallCandidates(a, b, c, { persons: [person] })[0].score;
    expect(inside).toBeCloseTo(free * DEFAULT_RALLY_CONFIG.ball.insidePersonWeight, 2);
  });

  it('is not fooled by a global brightness change (flicker)', () => {
    const bright = { ...bg, data: bg.data.map((v, i) => (i % 4 === 3 ? 255 : Math.min(255, v * 1.08))) };
    expect(detectBallCandidates(bg, bright, bg)).toHaveLength(0);
  });
});

describe('tracking', () => {
  it('links a parabola through clutter and short gaps, interpolates at most maxGapFrames', () => {
    const rand = rng(4);
    const frames: RallyFrame[] = [];
    for (let i = 0; i < 60; i++) {
      const t = i / 30;
      const balls = [];
      if (i !== 20 && i !== 21 && !(i >= 40 && i <= 44)) balls.push({ x: 100 + 12 * i, y: 300 - 40 * i + 1.2 * i * i, area: 6, score: 0.9 });
      for (let k = 0; k < 3; k++) balls.push({ x: rand() * 640, y: rand() * 360, area: 3, score: 0.5 });
      frames.push({ i, t, balls });
    }
    const tr = trackBall(frames, { fps: 30, width: 640 });
    const good = tr.points.filter((p, i) => p && Math.hypot(p.x - (100 + 12 * i), p.y - (300 - 40 * i + 1.2 * i * i)) < 1);
    expect(good.length).toBeGreaterThanOrEqual(53);
    expect(tr.points[20]?.interpolated).toBe(true); // 2 コマの欠けは補間
    expect(tr.points[42]).toBeNull(); // 5 コマの欠けは補間しない（30fps は 2 まで）
  });
});

describe('3D ballistic fit', () => {
  const cam = defaultCamera(640, 360);
  const P = projectionMatrix(cam);
  const traj = (t: number): [number, number, number] => {
    // 奥の打球：t=0 に (1, 12, 1.0) から手前へ、t=1 にバウンド
    const v = [0.5, -20, 3.9];
    return [1 + v[0] * t, 12 + v[1] * t, 1.0 + v[2] * t - 0.5 * 9.81 * t * t];
  };
  it('recovers the incoming flight from the bounce anchor', () => {
    const tb = 1.0;
    const B = traj(tb);
    // 正確な地面の時刻：z = 0 の根
    const pts: TrackPoint[] = [];
    for (let i = 1; i < 28; i++) {
      const t = i / 30;
      const q = project(P, traj(t))!;
      pts.push({ frame: i, t, x: q.x, y: q.y, interpolated: false, score: 1 });
    }
    const zRoot = (3.9 + Math.sqrt(3.9 ** 2 + 2 * 9.81 * 1.0)) / 9.81;
    const anchor = { t: zRoot, x: 1 + 0.5 * zRoot, y: 12 - 20 * zRoot };
    void B;
    const fit = fitBallistic(P, anchor, pts, false)!;
    expect(fit.rms).toBeLessThan(0.05);
    const p0 = positionAt(fit, 0);
    expect(Math.hypot(p0[0] - 1, p0[1] - 12, p0[2] - 1)).toBeLessThan(0.05);
  });

  it('finds the hit between two bounces (far hit, almost invisible in the image)', () => {
    // 奥のバウンド (−1, 8) at t=0 → 奥の人が t=0.45 に打つ → 手前に t=1.45 にバウンド
    const tb1 = 0;
    const v1 = [-1.5, 10, 4.0];
    const at1 = (t: number): [number, number, number] => [-1 + v1[0] * t, 8 + v1[1] * t, v1[2] * t - 0.5 * 9.81 * t * t];
    const th = 0.45;
    const H = at1(th);
    const T = 1.0;
    const land = { x: 2, y: -8 };
    const v2 = [(land.x - H[0]) / T, (land.y - H[1]) / T, (-H[2] + 0.5 * 9.81 * T * T) / T];
    const at2 = (t: number): [number, number, number] => [H[0] + v2[0] * (t - th), H[1] + v2[1] * (t - th), H[2] + v2[2] * (t - th) - 0.5 * 9.81 * (t - th) ** 2];
    const pts: TrackPoint[] = [];
    const rand = rng(2);
    for (let i = 1; i < 43; i++) {
      const t = i / 30;
      const q = project(P, t < th ? at1(t) : at2(t))!;
      pts.push({ frame: i, t, x: q.x + (rand() - 0.5) * 0.3, y: q.y + (rand() - 0.5) * 0.3, interpolated: false, score: 1 });
    }
    const h = hitBetweenBounces(P, { t: tb1, x: -1, y: 8 }, { t: th + T, x: land.x, y: land.y }, pts, 30)!;
    expect(Math.abs(h.t - th)).toBeLessThan(0.02);
    expect(Math.hypot(h.pos[0] - H[0], h.pos[1] - H[1], h.pos[2] - H[2])).toBeLessThan(0.3);
  });
});

describe('per-shot rules (rally-spec §4)', () => {
  const cfg = DEFAULT_RALLY_CONFIG;
  it('course: centre band = singles width / 3; same side = straight, opposite = cross; centre hit gives none', () => {
    expect(courseOf({ x: 1.0, y: 9 }, { x: 3, y: -12 }, cfg).course).toBe('center');
    expect(courseOf({ x: 3.0, y: 9 }, { x: 3, y: -12 }, cfg).course).toBe('straight');
    expect(courseOf({ x: -3.0, y: 9 }, { x: 3, y: -12 }, cfg).course).toBe('cross');
    expect(courseOf({ x: -3.0, y: 9 }, { x: 0.2, y: -12 }, cfg)).toEqual({ course: null, reason: 'center_hit' });
  });
  it('inCourt: net / near_line (±0.3m) / in / out, service box for serves', () => {
    expect(inCourtOf({ x: 0, y: -3 }, 'self', false, null, cfg)).toBe('net');
    expect(inCourtOf({ x: 1, y: 11.7 }, 'self', false, null, cfg)).toBe('near_line');
    expect(inCourtOf({ x: 1, y: 12.1 }, 'self', false, null, cfg)).toBe('near_line');
    expect(inCourtOf({ x: 1, y: 12.5 }, 'self', false, null, cfg)).toBe('out');
    expect(inCourtOf({ x: 1, y: 9 }, 'self', false, null, cfg)).toBe('in');
    expect(inCourtOf({ x: -2, y: 4 }, 'self', true, { x: 0.5, y: -12 }, cfg)).toBe('in');
    expect(inCourtOf({ x: 2, y: 4 }, 'self', true, { x: 0.5, y: -12 }, cfg)).toBe('out');
    expect(inCourtOf({ x: -2, y: -4 }, 'opponent', true, { x: 0.5, y: 12 }, cfg)).toBe('in');
  });
  it('config helpers', () => {
    expect(byFps(cfg.track.maxGapFrames, 30)).toBe(2);
    expect(byFps(cfg.track.maxGapFrames, 60)).toBe(3);
    const c = makeRallyConfig({ hand: 'left', depth: { deepWithinFromBaselineM: 3 } });
    expect(c.hand).toBe('left');
    expect(c.depth.deepWithinFromBaselineM).toBe(3);
    expect(c.depth.includeBeyondBaselineM).toBe(0.3);
    expect(DEFAULT_RALLY_CONFIG.depth.deepWithinFromBaselineM).toBe(4);
  });
});

describe('summary', () => {
  const base = (o: Partial<Shot>): Shot =>
    ({
      seq: 1, rally: 1, orderInRally: 1, by: 'self', playerShotNo: 1, t: 0, bounceT: null, flightSec: null, type: null, isReturn: false,
      hitPos: null, bounce: null, speedKmh: null, speedConfidence: null, course: null, deep: null, inCourt: null, missing: [], detail: {} as Shot['detail'],
      ...o,
    }) as Shot;
  it('counts self shots, averages only when ≥3 speeds, keeps "—" balls in the recent list', () => {
    const shots = [
      base({ seq: 1, by: 'opponent', playerShotNo: null, type: 'serve', speedKmh: 120 }),
      base({ seq: 2, playerShotNo: 1, type: 'forehand', speedKmh: 90, course: 'cross', deep: true, isReturn: true, t: 1 }),
      base({ seq: 3, by: 'opponent', playerShotNo: null, t: 2 }),
      base({ seq: 4, playerShotNo: 2, type: 'backhand_two', speedKmh: null, course: null, deep: false, t: 3 }),
      base({ seq: 5, playerShotNo: 3, type: 'forehand', speedKmh: 100, course: 'straight', deep: null, t: 4 }),
    ];
    const s = summarizeRally(shots, [{ index: 1, start: 0, end: 5, shotCount: 5 }]);
    expect(s.selfShots).toBe(3);
    expect(s.opponentShots).toBe(2);
    expect(s.speed).toMatchObject({ avgKmh: null, maxKmh: 100, maxShotSeq: 5, measured: 2, total: 3 });
    expect(s.deep).toEqual({ count: 1, of: 2, ratio: 0.5 });
    expect(s.course).toEqual({ cross: 1, straight: 1, center: 0, unknown: 1 });
    expect(s.opponentServeAvgKmh).toBe(120);
    expect(s.recent.map((r) => r.speedKmh)).toEqual([90, null, 100]);
    expect(s.longestRally).toBe(5);
    // 再生位置まで
    expect(summarizeRally(shots, [], undefined, 1.5).selfShots).toBe(1);
  });
});

describe('court samples and far poses', () => {
  it('combines start frames around the best-agreeing frame and ignores a wrong one', () => {
    const cam = defaultCamera(640, 360);
    const good = homographyOfCamera(cam);
    const sample = (H: number[], t: number) => ({ t, H, confidence: 1, matchedLines: 8, reprojErrorPx: 0.5, lineAgreement: 0.9 });
    // 1コマだけ、サービスラインをベースラインと取り違えたような当てはめ（大きくずれる）
    const wrong = scaleH(good, 1).map((v, i) => (i === 5 ? v - 60 : v));
    const r = combineCourtSamples([sample(good, 0), sample(good, 1 / 30), sample(wrong, 2 / 30), sample(good, 3 / 30)], undefined, undefined, {
      width: 640,
      height: 360,
    });
    expect(r.fit).not.toBeNull();
    expect(r.fit!.framesUsed).toBe(3);
    const p = applyH(r.fit!.H, { x: 0, y: -6.4 });
    const q = applyH(good, { x: 0, y: -6.4 });
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(0.5);
    // 半分以上がばらばらなら unstable
    const r2 = combineCourtSamples([sample(good, 0), sample(wrong, 1 / 30), sample(wrong.map((v, i) => (i === 2 ? v + 80 : v)), 2 / 30)], undefined, undefined, {
      width: 640,
      height: 360,
    });
    expect(r2.fit).toBeNull();
    expect(r2.reason).toBe('unstable');
  });

  it('adds a far player found in the far crop, but not the near player cut by the crop or a duplicate', () => {
    const body = (cx: number, top: number, bottom: number) =>
      Array.from({ length: 33 }, (_, i) => ({ x: cx + ((i % 3) - 1) * 0.05, y: top + ((bottom - top) * i) / 32, z: 0, visibility: 0.9 }));
    const crop = { sx: 100, sy: 100, sw: 400, sh: 100, dw: 1024, dh: 256 };
    // 奥の人（切り出しの中に足がある）
    const farPerson = body(0.5, 0.2, 0.9);
    // 手前の人の上半身（足首が切り出しの下に外れる）
    const nearCut = body(0.8, 0.5, 2.0);
    const out = mergeFarPoses([], [farPerson, nearCut], crop, 640, 360);
    expect(out).toHaveLength(1);
    expect(out[0][27].y).toBeCloseTo((100 + farPerson[27].y * 100) / 360, 3);
    // 全体画像ですでに取れている人は足さない
    const again = mergeFarPoses(out, [farPerson], crop, 640, 360);
    expect(again).toHaveLength(1);
  });
});
