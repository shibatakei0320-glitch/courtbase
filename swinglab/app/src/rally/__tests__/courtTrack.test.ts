/** コートの追跡（courtTrack.ts）：予測の近くで白線を当て直す・人で隠れても続ける・大きく外れたら ok: false */
import { describe, expect, it } from 'vitest';

import { boostOnCourtLines, homographyDistance, trackCourt } from '../courtTrack';
import { homographyOfCamera } from '../geometry';
import { cameraAt, courtCornersAt, frameImagePoint } from '../pipeline';
import type { RallyEngineResult } from '../types';
import { defaultCamera, renderCourt, rng, rotateCamera, toRgba } from './fixtures/synthRally';

const W = 960;
const H = 540;

function frameOf(yawDeg: number, pitchDeg: number, zoom: number, seed = 3) {
  const cam = rotateCamera(defaultCamera(W, H), (yawDeg * Math.PI) / 180, (pitchDeg * Math.PI) / 180, 0, zoom);
  return { cam, img: toRgba(renderCourt(cam, W, H, false), W, H, { noise: 3, rand: rng(seed) }), H: homographyOfCamera(cam) };
}

describe('trackCourt', () => {
  it('re-fits the court from the previous frame after a pan + zoom step (sub-pixel)', () => {
    const prev = frameOf(0, 0, 1);
    const cur = frameOf(0.6, -0.3, 1.02); // 1 コマで約 7px のパン・2% のズーム
    expect(homographyDistance(prev.H, cur.H, W, H)).toBeGreaterThan(5);
    const r = trackCourt(cur.img, prev.H);
    expect(r.ok).toBe(true);
    expect(r.hLines).toBeGreaterThanOrEqual(2);
    expect(r.vLines).toBeGreaterThanOrEqual(2);
    expect(homographyDistance(r.H, cur.H, W, H)).toBeLessThan(0.5);
  });

  it('keeps tracking when a player covers part of the lines', () => {
    const prev = frameOf(0, 0, 1);
    const cur = frameOf(-0.4, 0.2, 0.99, 4);
    // 手前のベースラインとサイドラインの一部を人（暗い塊）で隠す
    const d = cur.img.data;
    for (let y = 330; y < 540; y++)
      for (let x = 380; x < 560; x++) {
        const p = (y * W + x) * 4;
        d[p] = 60;
        d[p + 1] = 50;
        d[p + 2] = 45;
      }
    const r = trackCourt(cur.img, prev.H);
    expect(r.ok).toBe(true);
    expect(homographyDistance(r.H, cur.H, W, H)).toBeLessThan(0.6);
  });

  it('reports ok: false when the prediction is far off (needs re-detection)', () => {
    const cur = frameOf(0, 0, 1);
    const far = frameOf(6, 0, 1); // 約 70px ずれた予測
    const r = trackCourt(cur.img, far.H, undefined, { searchPx: 8 });
    expect(r.ok).toBe(false);
  });

  it('boostOnCourtLines raises the values on the projected lines only', () => {
    const { H: Hc } = frameOf(0, 0, 1);
    const map = new Float32Array(W * H).fill(10);
    boostOnCourtLines(map, Hc, W, H, 2);
    const boosted = map.filter((v) => v === 20).length;
    expect(boosted).toBeGreaterThan(2000);
    expect(boosted).toBeLessThan(W * H * 0.2);
    expect(map[5 * W + 5]).toBe(10); // 空（画面の左上）はそのまま
  });
});

describe('camera path helpers', () => {
  it('maps reference image points to the frame at time t', () => {
    const a = frameOf(0, 0, 1);
    const b = frameOf(1, 0, 1);
    const result = {
      court: { result: { fit: { H: a.H } } },
      camera: { frames: [{ t: 0, H: a.H, ok: true }, { t: 1, H: b.H, ok: true }], maxMovePx: 10, lostSec: 0 },
      width: W,
      height: H,
    } as unknown as RallyEngineResult;
    expect(cameraAt(result, 0.5)).toBe(a.H);
    expect(cameraAt(result, 1.2)).toBe(b.H);
    // 基準の座標の点（コートの中心）→ 1 秒のコマでは、そのコマの H で写した位置
    const refPt = { x: (a.H[2] / a.H[8]), y: a.H[5] / a.H[8] };
    const q = frameImagePoint(result, 1, refPt);
    expect(Math.abs(q.x - b.H[2] / b.H[8])).toBeLessThan(1e-6);
    expect(Math.abs(q.y - b.H[5] / b.H[8])).toBeLessThan(1e-6);
    const c0 = courtCornersAt(result, 0)!;
    const c1 = courtCornersAt(result, 1)!;
    expect(c1[0][0]).toBeLessThan(c0[0][0]); // 右を向くと、コートは画面の左へ
  });
});
