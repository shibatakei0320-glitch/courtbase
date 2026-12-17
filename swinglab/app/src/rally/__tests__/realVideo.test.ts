/**
 * 撮ったままの実動画（撮影ガイドの前提を外れた3本：低い位置・手持ちズーム・観客席からのダブルス）の検証で見つかった
 * 失敗の原因ごとの修正を、合成データで確かめる。実動画のデータ（画素・座標）は使っていない。
 *
 * - コート：日の当たった芝の粒が「白線」になり誤ったコートを合格させた／地平線より上の線を「手前に残った線」と数えた
 * - ボール：空など明るい背景の前の球は前後のコマより暗く、明るさの増加では見つからない
 * - ダブルス：同じ側の 2 人のうち球に近い人を打った人に。決められなければ種類・打った位置を出さない
 * - スマッシュをサーブにしない（打つ前に遠くから球が来た）
 * - 誤った着地点を出さない（追えていない区間・不確かな位置・打った人の側・信頼度の低い打球）
 */
import { describe, expect, it } from 'vitest';

import { detectBalls } from '../ball';
import { DEFAULT_RALLY_CONFIG, makeRallyConfig } from '../config';
import { detectCourt, extractLinePixels } from '../court';
import { applyH, homographyOfCamera, invertH } from '../geometry';
import { applyRallyQuality, computeShots, inCourtOf } from '../metrics';
import { assignSides } from '../persons';
import type { BallTrack, BounceEvent, CourtFit, HitEvent, RgbaImage, Shot, TrackPoint } from '../types';
import { defaultCamera, poseToLandmarks, renderCourt, rng, skeleton, toRgba } from './fixtures/synthRally';

const W = 960;
const H = 540;
const FPS = 30;
const cam = defaultCamera(W, H);
const Hc = homographyOfCamera(cam);
const court = { H: Hc, Hinv: invertH(Hc)!, confidence: 1, matchedLines: 9, reprojErrorPx: 0.5, lineAgreement: 1, source: 'auto' } as unknown as CourtFit;
const img = (x: number, y: number) => applyH(Hc, { x, y });
const ctx = { court, fps: FPS, width: W, height: H };

function plain(w: number, h: number, rgb: [number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...rgb, 255], i * 4);
  return { width: w, height: h, data };
}
function fillRect(im: RgbaImage, x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]): void {
  for (let y = Math.max(0, y0); y < Math.min(im.height, y1); y++)
    for (let x = Math.max(0, x0); x < Math.min(im.width, x1); x++) im.data.set(rgb, (y * im.width + x) * 4);
}

describe('court lines on real-looking ground', () => {
  it('removes dense bright grains (sunlit grass) but keeps a thin dotted far line', () => {
    const im = plain(960, 540, [90, 130, 90]);
    // 奥の細い点線（2px の点が 5px おき）
    for (let x = 200; x < 760; x += 5) fillRect(im, x, 100, x + 2, 101, [235, 235, 235]);
    // 手前の地面：明るい粒（2×2）が密集
    const rand = rng(11);
    for (let k = 0; k < 6000; k++) {
      const x = Math.floor(rand() * 958);
      const y = 300 + Math.floor(rand() * 238);
      fillRect(im, x, y, x + 2, y + 2, [200, 205, 190]);
    }
    const px = extractLinePixels(im, DEFAULT_RALLY_CONFIG.court);
    let line = 0;
    let grains = 0;
    for (let k = 0; k < px.count; k++) {
      if (px.ys[k] >= 99 && px.ys[k] <= 102) line++;
      if (px.ys[k] >= 300) grains++;
    }
    expect(line).toBeGreaterThan(150);
    // 粒の画素は（無効にしたときと比べて）ほとんど残らない
    const off = extractLinePixels(im, makeRallyConfig({ court: { minComponentPx: 0 } }).court);
    let grainsOff = 0;
    for (let k = 0; k < off.count; k++) if (off.ys[k] >= 300) grainsOff++;
    expect(grainsOff).toBeGreaterThan(5000);
    expect(grains).toBeLessThan(grainsOff * 0.1);
  });

  it('a low camera with a bright horizontal line above the horizon (fence, building) still finds the court', () => {
    const c = defaultCamera(W, H, { eye: [-1.2, -11.885 - 6.5, 2.8] });
    const im = toRgba(renderCourt(c, W, H, false), W, H, { noise: 5, rand: rng(7) });
    // 地平線より上（画面の上端近く）に長い白い横線
    fillRect(im, 0, 30, W, 33, [240, 240, 240]);
    const r = detectCourt(im, DEFAULT_RALLY_CONFIG);
    expect(r.fit, `reason=${r.reason}`).not.toBeNull();
    const truth = homographyOfCamera(c);
    const p = applyH(r.fit!.H, { x: 4.115, y: -11.885 });
    const q = applyH(truth, { x: 4.115, y: -11.885 });
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(3);
  });
});

describe('court lines on real-looking ground (2)', () => {
  it('bright grains in front of the near baseline (lined up by Hough) do not reject the right court', () => {
    const c = defaultCamera(W, H, { eye: [-1.2, -11.885 - 6.5, 2.8] });
    const im = toRgba(renderCourt(c, W, H, false), W, H, { noise: 5, rand: rng(7) });
    const truth = homographyOfCamera(c);
    const nearY = Math.max(applyH(truth, { x: -5.5, y: -11.885 }).y, applyH(truth, { x: 5.5, y: -11.885 }).y);
    // 手前の地面に、横に並びがちな明るい粒（芝目の筋のように 3×1 の粒が帯状に密集）
    const rand = rng(5);
    for (let k = 0; k < 9000; k++) {
      const x = Math.floor(rand() * (W - 3));
      const y = Math.floor(nearY + 12 + rand() * (H - nearY - 14));
      if (y < H - 1) fillRect(im, x, y, x + 3, y + 1, [205, 210, 195]);
    }
    const r = detectCourt(im, DEFAULT_RALLY_CONFIG);
    expect(r.fit, `reason=${r.reason}`).not.toBeNull();
    const p = applyH(r.fit!.H, { x: -4.115, y: -11.885 });
    const q = applyH(truth, { x: -4.115, y: -11.885 });
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(3);
  });
});

describe('ball in front of a bright sky', () => {
  const sky: [number, number, number] = [218, 224, 234];
  const ball: [number, number, number] = [150, 160, 95]; // 空より暗い黄緑（明るさは前後のコマより下がる）
  const frame = (x: number) => {
    const im = plain(200, 120, sky);
    fillRect(im, x - 2, 58, x + 2, 62, ball);
    return im;
  };
  const run = (config = DEFAULT_RALLY_CONFIG, f = frame) =>
    detectBalls({ cur: { img: f(100) }, prev: { img: f(90) }, next: { img: f(110) }, prev2: { img: f(80) }, next2: { img: f(120) } }, { config });

  it('is found by the increase of yellowness', () => {
    const c = run();
    expect(c.length).toBeGreaterThan(0);
    expect(Math.hypot(c[0].x - 99.5, c[0].y - 59.5)).toBeLessThan(1.5);
  });
  it('is not found by brightness alone (yellowGain 0)', () => {
    expect(run(makeRallyConfig({ ball: { yellowGain: 0 } }))).toHaveLength(0);
  });
  it('the yellowness cue is off in a dark (night) scene', () => {
    const dark = (x: number) => {
      // 背景より暗く、黄色みは下限（40）を超える球
      const im = plain(200, 120, [60, 65, 110]);
      fillRect(im, x - 2, 58, x + 2, 62, [52, 57, 10]);
      return im;
    };
    expect(run(DEFAULT_RALLY_CONFIG, dark)).toHaveLength(0);
  });
});

describe('doubles: who hit the ball', () => {
  const nearPose = (x: number, y: number) => poseToLandmarks(cam, skeleton('near', { x, y }, null, null, 'right'), W, H);
  const back = nearPose(1.5, -11.5);
  const front = nearPose(-1.5, -3);
  it('takes the same-side player nearest to the ball', () => {
    const atFront = img(-1.2, -3);
    const s = assignSides([back, front], W, H, court, { x: atFront.x, y: atFront.y - 40 });
    expect(s.near).toBe(front);
    expect(s.ambiguous?.near).toBe(false);
    // 球が分からなければ従来どおりベースライン側
    expect(assignSides([back, front], W, H, court).near).toBe(back);
  });
  it('is ambiguous when the ball is far from both', () => {
    const s = assignSides([back, front], W, H, court, img(4.5, -7));
    expect(s.ambiguous?.near).toBe(true);
  });
});

function hitAt(t: number, feet: { x: number; y: number }, stroke: 'serve' | 'forehand', confidence = 0.99): HitEvent {
  const ballP: [number, number, number] = stroke === 'serve' ? [feet.x + 0.3, feet.y + 0.3, 2.7] : [feet.x + 0.8, feet.y + 0.3, 1];
  const pose = poseToLandmarks(cam, skeleton('near', feet, stroke, ballP, 'right'), W, H);
  const image = applyH(Hc, { x: ballP[0], y: ballP[1] });
  // 高さの分だけ画面の上へ（だいたい）
  const top = poseToLandmarks(cam, [[ballP[0], ballP[1], ballP[2]]], W, H)[0];
  return { kind: 'hit', frame: Math.round(t * FPS), t, tSigma: 0.017, image: { x: top.x * W, y: top.y * H || image.y }, side: 'near', confidence, pose, wristDistRatio: 0.2 };
}
function bounce(t: number, at: { x: number; y: number }, sigmaM = 0.1, confidence = 1): BounceEvent {
  return { kind: 'bounce', frame: Math.round(t * FPS), t, tSigma: 0.017, image: img(at.x, at.y), court: at, sigmaM, residualPx: 0.5, confidence };
}
function track(pts: { t: number; x: number; y: number }[], n = 200): BallTrack {
  const points: (TrackPoint | null)[] = new Array(n).fill(null);
  for (const p of pts) {
    const f = Math.round(p.t * FPS);
    points[f] = { frame: f, t: f / FPS, x: p.x, y: p.y, interpolated: false, score: 1 };
  }
  return { points, segments: [] };
}

describe('serve or smash', () => {
  const feet = { x: 1, y: -11.6 };
  it('a ball tossed above the server is a serve', () => {
    const h = hitAt(2, feet, 'serve');
    const pts = [];
    for (let t = 1.2; t < 1.97; t += 1 / FPS) pts.push({ t, x: h.image.x + 2, y: h.image.y + 30 * Math.sin((t - 1.2) * 4) });
    for (let t = 2.03; t < 2.8; t += 1 / FPS) pts.push({ t, x: h.image.x + (t - 2) * 60, y: h.image.y - (t - 2) * 40 });
    const s = computeShots([h, bounce(2.6, { x: -1, y: 5 })], track(pts), [], ctx).shots[0];
    expect(s.type).toBe('serve');
  });
  it('a ball coming from far away and hit overhead is not called a serve (smash)', () => {
    const h = hitAt(2, feet, 'serve');
    const pts = [];
    for (let t = 1.2; t < 1.97; t += 1 / FPS) pts.push({ t, x: h.image.x + (2 - t) * 300, y: h.image.y - (2 - t) * 100 });
    const s = computeShots([h, bounce(2.6, { x: -1, y: 5 })], track(pts), [], ctx).shots[0];
    expect(s.type).toBeNull();
    expect(s.missing).toContainEqual({ field: 'type', reason: 'type_unclear' });
  });
});

describe('landings are not shown when they cannot be trusted', () => {
  const h = hitAt(1, { x: 0.5, y: -11 }, 'forehand');
  const full = (t0: number, t1: number) => {
    const pts = [];
    for (let t = t0; t <= t1; t += 1 / FPS) pts.push({ t, x: 100, y: 100 });
    return track(pts);
  };
  it('a bounce while the camera was not followed (excluded range)', () => {
    const s = computeShots([h, bounce(1.8, { x: 1, y: 8 })], full(1, 1.8), [], { ...ctx, excludedRanges: [{ start: 1.5, end: 2 }] }).shots[0];
    expect(s.bounce).toBeNull();
    expect(s.missing).toContainEqual({ field: 'bounce', reason: 'camera_moved' });
  });
  it('a bounce whose position is uncertain (> maxLandingSigmaM)', () => {
    const s = computeShots([h, bounce(1.8, { x: 1, y: 8 }, 1.4)], full(1, 1.8), [], ctx).shots[0];
    expect(s.bounce).toBeNull();
    expect(s.speedKmh).toBeNull();
  });
  it('a moderately uncertain bounce keeps its landing but not deep / course, and the line band widens', () => {
    const s = computeShots([h, bounce(1.8, { x: 1, y: 9 }, 0.9)], full(1, 1.8), [], ctx).shots[0];
    expect(s.bounce).not.toBeNull();
    expect(s.deep).toBeNull();
    expect(s.course).toBeNull();
    expect(inCourtOf({ x: 1, y: 11.0 }, 'self', false, null, DEFAULT_RALLY_CONFIG)).toBe('in');
    expect(inCourtOf({ x: 1, y: 11.0 }, 'self', false, null, DEFAULT_RALLY_CONFIG, 0.6)).toBe('near_line');
  });
  it('in a low-quality rally: no reference landing on the hitter’s own side or after an unsure hit', () => {
    const mk = (by: 'self' | 'opponent', t: number, y: number, hitConfidence = 0.99): Shot =>
      ({
        seq: 1, rally: 1, orderInRally: 1, by, playerShotNo: by === 'self' ? 1 : null, t, bounceT: t + 0.8, flightSec: 0.8, type: null, isReturn: false,
        hitPos: { x: 0, y: by === 'self' ? -11 : 11 }, bounce: { x: 1, y }, speedKmh: null, speedConfidence: null, course: null, deep: null, inCourt: 'in', missing: [],
        detail: { side: by === 'self' ? 'near' : 'far', hitFrame: 0, hitImage: { x: 0, y: 0 }, bounceImage: null, distanceM: null, hitSigmaM: null, bounceSigmaM: 0.1, flightSigmaSec: null, relError: null, trackedPoints: 0, expectedPoints: 0, hitConfidence, bounceConfidence: 1, typeConfidence: null, rawSpeedKmh: null },
      }) as Shot;
    const shots = [mk('self', 1, -8), mk('self', 3, 9), mk('self', 5, 8, 0.3)].map((s, i) => ({ ...s, seq: i + 1 }));
    const q = applyRallyQuality(shots, [{ index: 1, start: 1, end: 6, shotCount: 3 }]);
    expect(q.rallies[0].quality).toBe('low');
    expect(q.shots.map((s) => s.bounce)).toEqual([null, { x: 1, y: 9 }, null]);
  });
});
