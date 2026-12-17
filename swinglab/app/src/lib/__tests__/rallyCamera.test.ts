/** 再生中の重ね描きを、再生時刻のカメラ（動き・カット）で写す（lib/rallyView のカメラの部分） */
import { describe, expect, it } from 'vitest';

import { courtFromCorners, frameImagePoint, summarizeRally, type CourtFit, type Homography, type RallyEngineResult, type Shot } from '../../rally';
import { CAMERA_KEEP_PX, cameraFollowed, cameraOkAt, coreOf, cutBefore, cutInfo, engineView, overlayAt, packCamera, segmentAt } from '../rallyView';

const W = 640;
const Hh = 360;
const FPS = 30;

/** 画像を dx だけ横に動かした H（T(dx)·H） */
function shifted(H: Homography, dx: number): Homography {
  return [H[0] + dx * H[6], H[1] + dx * H[7], H[2] + dx * H[8], H[3], H[4], H[5], H[6], H[7], H[8]];
}

function baseFit(): CourtFit {
  const r = courtFromCorners({ nearLeft: { x: 150, y: 330 }, nearRight: { x: 490, y: 330 }, farRight: { x: 390, y: 90 }, farLeft: { x: 250, y: 90 } });
  if (!r.fit) throw new Error('fit');
  // 自動で見つけたコートとして使う（手で指定したときは追跡しない）
  return { ...r.fit, source: 'auto' };
}

function shot(p: Partial<Shot> & Pick<Shot, 'seq' | 't'>): Shot {
  return {
    rally: 1,
    orderInRally: 1,
    by: 'self',
    playerShotNo: p.seq,
    bounceT: p.t + 0.6,
    flightSec: 0.6,
    type: 'forehand',
    isReturn: false,
    hitPos: { x: 0, y: -12 },
    bounce: { x: 1, y: 9 },
    speedKmh: 80,
    speedConfidence: 'high',
    course: 'cross',
    deep: true,
    inCourt: 'in',
    missing: [],
    detail: {
      side: 'near',
      hitFrame: Math.round(p.t * FPS),
      hitImage: { x: 300, y: 300 },
      bounceImage: { x: 330, y: 120 },
      distanceM: 20,
      hitSigmaM: 0.2,
      bounceSigmaM: 0.2,
      flightSigmaSec: 0.01,
      relError: 0.02,
      trackedPoints: 10,
      expectedPoints: 12,
      hitConfidence: 0.9,
      bounceConfidence: 0.9,
      typeConfidence: 0.9,
      rawSpeedKmh: 80,
    },
    ...p,
  };
}

/**
 * 6 秒の合成：0〜3 秒は右へ 1 秒に 30px パン、3 秒でカット（別の画角＝さらに 100px 右、止まったカメラ）。
 * 1 秒目と 4 秒目に自分の打球。ボールは基準の座標で (320,200) から右へ動く。
 */
function synth(opts: { cutAt?: number; lostFrom?: number } = {}): RallyEngineResult {
  const fit = baseFit();
  const cutAt = opts.cutAt ?? 3;
  const n = 6 * FPS;
  const seg2 = shifted(fit.H, 100);
  const frames = Array.from({ length: n }, (_, i) => {
    const t = i / FPS;
    const H = t >= cutAt ? seg2 : shifted(fit.H, 30 * t);
    return { t, H, ok: opts.lostFrom == null || t < opts.lostFrom };
  });
  const points = Array.from({ length: n }, (_, i) => ({ frame: i, t: i / FPS, x: 320 + (i % 30) * 4, y: 200, interpolated: false, score: 1 }));
  const shots = [shot({ seq: 1, t: 1 }), shot({ seq: 2, t: 4, rally: 2 })];
  const rallies = [
    { index: 1, start: 0.8, end: 2.9, shotCount: 1 },
    { index: 2, start: 3.8, end: 5.9, shotCount: 1 },
  ];
  return {
    engineVersion: 'test',
    court: { result: { fit }, corners: null, excludedRanges: [] },
    rallies,
    shots,
    summary: summarizeRally(shots, rallies),
    track: { points, segments: [] },
    events: [],
    width: W,
    height: Hh,
    fps: FPS,
    camera: { frames, maxMovePx: 190, lostSec: 0, segments: [{ start: 0, courtH: fit.H }, { start: cutAt, courtH: fit.H }] },
  } as unknown as RallyEngineResult;
}

describe('カメラの動きの保存（間引き）', () => {
  it('止まっている間は1コマにまとめ、動いている間・カットの前後は残す。保存した形からエンジンの関数で同じ位置になる', () => {
    const res = synth();
    const core = coreOf(res);
    const cam = core.view!.camera!;
    // 動いている間（1コマ 1px）は毎コマ、カットの後（止まっている）は始まりと最後だけ
    expect(cam.frames.length).toBeLessThan(res.camera!.frames.length);
    expect(cam.frames.some((r) => Math.abs(r[0] - 3) < 1e-6)).toBe(true);
    const v = engineView(core)!;
    for (const t of [0, 0.5, 1.23, 2.9, 3, 4.4, 5.9]) {
      const p = { x: 300, y: 200 };
      const a = frameImagePoint(res, t, p);
      const b = frameImagePoint(v, t, p);
      expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(CAMERA_KEEP_PX + 0.05);
      expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(CAMERA_KEEP_PX + 0.05);
    }
  });

  it('追えた・追えないが変わったコマは残す', () => {
    const res = synth({ lostFrom: 5 });
    const packed = packCamera(res.camera!);
    expect(packed.frames.some((r) => r[1] === 0 && Math.abs(r[0] - 5) < 1e-6)).toBe(true);
    const core = coreOf(res);
    expect(cameraOkAt(core, 4.9)).toBe(true);
    expect(cameraOkAt(core, 5.2)).toBe(false);
  });

  it('前の版の記録（view なし）は固定のカメラとして描く', () => {
    const core = coreOf(synth());
    const old = { ...core, view: undefined };
    const ov = overlayAt(old, core.shots[0], 1.2);
    // 基準の座標のまま（ずらさない）
    const [, x, y] = core.trail.find(([f]) => f === Math.round(1.2 * FPS))!;
    expect(ov.ball).toEqual([x, y]);
    expect(ov.lines).toEqual([]);
    expect(engineView(old)).toBeNull();
  });
});

describe('再生時刻のカメラで重ね描く', () => {
  it('パン中は、軌跡とボールをそのコマの位置（右へ 30px/秒）にずらす', () => {
    const core = coreOf(synth());
    const t = 1.5;
    const ov = overlayAt(core, core.shots[0], t);
    const f = Math.round(t * FPS);
    const [, x, y] = core.trail.find(([k]) => k === f)!;
    expect(ov.ball![0]).toBeCloseTo(x + (30 * t) / W, 3);
    expect(ov.ball![1]).toBeCloseTo(y, 3);
    expect(ov.trail.length).toBeGreaterThan(0);
    // 軌跡の最後の点も同じだけずれる
    const last = ov.trail[ov.trail.length - 1].pts.at(-1)!;
    expect(last[0]).toBeCloseTo(x + (30 * t) / W, 3);
  });

  it('バウンドの輪は、そのコマのコートの上（着地点 m を cameraAt で写した位置）に描く', () => {
    const core = coreOf(synth());
    const ov = overlayAt(core, core.shots[0], 1.7);
    expect(ov.bounce).not.toBeNull();
    const still = overlayAt({ ...core, view: { fit: core.view!.fit } }, core.shots[0], 1.7);
    // 止まったカメラとの差 = パンの量（1.7 秒 × 30px）
    expect((ov.bounce!.c[0] - still.bounce!.c[0]) * W).toBeCloseTo(30 * 1.7, 0);
    // 輪は奥のほうが平たい（地面の上の円を写したもの）
    const xs = ov.bounce!.ring.map((p) => p[0] * W);
    const ys = ov.bounce!.ring.map((p) => p[1] * Hh);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(Math.max(...ys) - Math.min(...ys));
  });

  it('コートの線は再生時刻のコマの位置で、カットの後は新しい画角の位置', () => {
    const core = coreOf(synth());
    const before = overlayAt(core, null, 0).lines[0][0][0];
    const after = overlayAt(core, null, 3.5).lines[0][0][0];
    expect((after - before) * W).toBeCloseTo(100, 0);
  });

  it('カットの後は、前の区間の打球の軌跡・バウンドの輪を描かず、今の区間の点だけを使う', () => {
    const core = coreOf(synth());
    // 3.2 秒：今の打球（1 秒目）は前の区間の球
    const ov = overlayAt(core, core.shots[0], 3.2);
    expect(ov.segment).toBe(1);
    expect(ov.trail).toEqual([]);
    expect(ov.bounce).toBeNull();
    expect(ov.ball).not.toBeNull();
    // 4.3 秒：今の区間の打球。軌跡はカット（3 秒）より前の点を含まない
    const ov2 = overlayAt(core, core.shots[1], 4.3);
    expect(ov2.trail.length).toBeGreaterThan(0);
    const xs = ov2.trail.flatMap((s) => s.pts.map((p) => p[0]));
    expect(Math.min(...xs) * W).toBeGreaterThanOrEqual(320 + 100 - 1);
  });

  it('コートを追えていないコマでは、軌跡・ボール・輪を出さない', () => {
    const core = coreOf(synth({ lostFrom: 1.2 }));
    const ov = overlayAt(core, core.shots[0], 1.5);
    expect(ov.lost).toBe(true);
    expect(ov.trail).toEqual([]);
    expect(ov.ball).toBeNull();
    expect(ov.bounce).toBeNull();
  });
});

describe('区間（カット）の情報', () => {
  it('区間の数と始まり・一覧の区切り・条件', () => {
    const core = coreOf(synth());
    expect(cutInfo(core)).toEqual({ count: 1, starts: [3] });
    expect(segmentAt(core, 2.99)).toBe(0);
    expect(segmentAt(core, 3)).toBe(1);
    expect(cutBefore(core, core.shots[0], core.shots[1])).toBe(3);
    expect(cutBefore(core, null, core.shots[0])).toBeNull();
    expect(cameraFollowed(core)).toBe(true);
    expect(cameraFollowed({ ...core, court: { ...core.court, source: 'manual' } })).toBe(false);
  });

  it('区間が分かれていなければ null', () => {
    const res = synth();
    const one = { ...res, camera: { ...res.camera!, segments: undefined } } as RallyEngineResult;
    expect(cutInfo(coreOf(one))).toBeNull();
  });
});
