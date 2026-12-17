import { describe, expect, it } from 'vitest';

import { DEFAULT_RALLY_CONFIG } from '../config';
import { cameraMovedRanges, COURT_CORNERS_M, combineCourtSamples, courtFromCorners, detectCourt, lineAgreement } from '../court';
import { applyH, cameraFromHomography, cameraCenter, homographyOfCamera, scaleH } from '../geometry';
import type { CourtCorners, CourtSample, Homography } from '../types';
import { defaultCamera, renderCourt, rng, shiftCamera, toRgba } from './fixtures/synthRally';

const W = 960;
const H = 540;

function cornerError(Hest: Homography, Htrue: Homography): number {
  let worst = 0;
  for (const k of Object.keys(COURT_CORNERS_M) as (keyof CourtCorners)[]) {
    const a = applyH(Hest, COURT_CORNERS_M[k]);
    const b = applyH(Htrue, COURT_CORNERS_M[k]);
    worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y));
  }
  return worst;
}

describe('court detection on synthetic images', () => {
  const cases: { name: string; night: boolean; noise: number; roll?: number; eye?: [number, number, number] }[] = [
    { name: 'day', night: false, noise: 4 },
    { name: 'night', night: true, noise: 6 },
    { name: 'day, tilted 2deg, noisy', night: false, noise: 10, roll: (2 * Math.PI) / 180 },
    { name: 'lower camera (2.8m), offset', night: false, noise: 5, eye: [-1.2, -11.885 - 6.5, 2.8] },
  ];
  for (const c of cases) {
    it(`finds the court: ${c.name}`, () => {
      const cam = defaultCamera(W, H, { roll: c.roll, eye: c.eye });
      const bg = renderCourt(cam, W, H, c.night);
      const img = toRgba(bg, W, H, { noise: c.noise, rand: rng(7) });
      const r = detectCourt(img, DEFAULT_RALLY_CONFIG);
      expect(r.fit, `reason=${r.reason}`).not.toBeNull();
      const err = cornerError(r.fit!.H, homographyOfCamera(cam));
      // 960 幅で四隅（奥を含む）のずれ 3px 以内
      expect(err).toBeLessThan(3);
      expect(r.fit!.lineAgreement).toBeGreaterThan(0.6);
      expect(r.fit!.matchedLines).toBeGreaterThanOrEqual(6);
    });
  }

  it('fails with a reason on an image without a court', () => {
    const img = { width: 320, height: 180, data: new Uint8ClampedArray(320 * 180 * 4).fill(60) };
    const r = detectCourt(img);
    expect(r.fit).toBeNull();
    expect(r.reason).toBe('too_few_line_pixels');
  });

  it('takes the median over shaky frames and detects camera motion by agreement', () => {
    const cam = defaultCamera(W, H);
    const rand = rng(3);
    const samples: CourtSample[] = [];
    for (let i = 0; i < 4; i++) {
      const dx = (rand() - 0.5) * 2;
      const dy = (rand() - 0.5) * 2;
      const bg = renderCourt(shiftCamera(cam, dx, dy), W, H, false);
      const r = detectCourt(toRgba(bg, W, H, { noise: 4, rand }));
      expect(r.fit).not.toBeNull();
      samples.push({
        t: i / 30,
        H: scaleH(r.fit!.H, 640 / W),
        confidence: r.fit!.confidence,
        matchedLines: r.fit!.matchedLines,
        reprojErrorPx: r.fit!.reprojErrorPx,
        lineAgreement: r.fit!.lineAgreement,
      });
    }
    const combined = combineCourtSamples(samples);
    expect(combined.fit).not.toBeNull();
    expect(cornerError(combined.fit!.H, scaleH(homographyOfCamera(cam), 640 / W))).toBeLessThan(1.5);
    // 同じカメラなら一致率は高く、大きく動かすと下がる
    const H960 = scaleH(combined.fit!.H, W / 640);
    const same = lineAgreement(toRgba(renderCourt(cam, W, H, false), W, H), H960);
    const moved = lineAgreement(toRgba(renderCourt(shiftCamera(cam, 40, 25), W, H, false), W, H), H960);
    expect(same).toBeGreaterThan(0.8);
    expect(moved).toBeLessThan(0.4);
    const ranges = cameraMovedRanges(
      [
        { t: 0, lineAgreement: same },
        { t: 3, lineAgreement: same },
        { t: 6, lineAgreement: moved },
        { t: 9, lineAgreement: moved },
      ],
      10,
    );
    expect(ranges).toEqual([{ start: 4.5, end: 10, reason: 'camera_moved' }]);
  });

  it('builds a homography from the four singles corners (manual fallback) and recovers the camera', () => {
    const cam = defaultCamera(640, 360);
    const Ht = homographyOfCamera(cam);
    const corners = {
      nearLeft: applyH(Ht, COURT_CORNERS_M.nearLeft),
      nearRight: applyH(Ht, COURT_CORNERS_M.nearRight),
      farLeft: applyH(Ht, COURT_CORNERS_M.farLeft),
      farRight: applyH(Ht, COURT_CORNERS_M.farRight),
    };
    const r = courtFromCorners(corners);
    expect(r.fit?.source).toBe('manual');
    expect(cornerError(r.fit!.H, Ht)).toBeLessThan(1e-6);
    const camEst = cameraFromHomography(r.fit!.H, 640, 360)!;
    expect(camEst.f).toBeCloseTo(cam.f, 0);
    const c1 = cameraCenter(camEst);
    const c2 = cameraCenter(cam);
    expect(Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2])).toBeLessThan(0.05);
    // 手前と奥が逆
    expect(courtFromCorners({ ...corners, nearLeft: corners.farLeft, farLeft: corners.nearLeft }).fit).toBeNull();
  });
});
