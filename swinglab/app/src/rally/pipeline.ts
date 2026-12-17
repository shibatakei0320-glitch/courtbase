/**
 * ラリー分析の入口（RN 側、純 TS）。WebView の 'rally' 解析の結果（RallyFrames）から、
 * コート → 追跡 → 打球・バウンド → 球ごとの数値 → まとめ を計算する。
 *
 *   const result = analyzeRally(frames, { config: makeRallyConfig({ hand: 'left' }) });
 *   // 自動検出に失敗したら（result.court.result.fit === null）、四隅タップの結果で計算し直す（WebView は再実行不要）
 *   const again = analyzeRally(frames, { manualCorners: { nearLeft: { x: 0.21, y: 0.88 }, ... } });
 */
import { COURT, DEFAULT_RALLY_CONFIG, RALLY_ENGINE_VERSION, type RallyConfig } from './config';
import { cameraMovedRanges, combineCourtSamples, cornersOf, courtFromCorners } from './court';
import { detectEvents } from './events';
import { relativeH } from './courtTrack';
import { applyH, invertH, mat3Inv, mat3Mul, median, normalizeH } from './geometry';
import { applyRallyQuality, computeShots } from './metrics';
import { summarizeRally } from './summary';
import { trackBall } from './track';
import type { BallCandidate, CameraTrack, CourtCorners, CourtFit, CourtResult, Homography, PersonPose, Pt, RallyEngineResult, RallyFrame, RallyFrames } from './types';

export type AnalyzeRallyOptions = {
  config?: RallyConfig;
  /** 四隅タップ（予備の手段）。正規化座標（0〜1）。シングルスコートの四隅 */
  manualCorners?: CourtCorners;
};

/**
 * ボール候補を残す範囲：地面の上でコート＋余白（研究部§2.3-1）の左右の線の内側、手前の線より奥。
 * 空中のボールは画面で上に写るので、上方向には制限しない。消失点より上は左右も制限しない。
 */
export function ballRegionFilter(fit: CourtFit, marginM: number): (c: BallCandidate) => boolean {
  const X = COURT.doublesHalfWidth + marginM;
  const Ynear = -COURT.halfLength - marginM;
  const Yfar = COURT.halfLength + marginM;
  const L0 = applyH(fit.H, { x: -X, y: Ynear });
  const L1 = applyH(fit.H, { x: -X, y: Yfar });
  const R0 = applyH(fit.H, { x: X, y: Ynear });
  const R1 = applyH(fit.H, { x: X, y: Yfar });
  const side = (a: { x: number; y: number }, b: { x: number; y: number }, p: { x: number; y: number }) =>
    (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const topY = Math.min(L1.y, R1.y);
  return (c) => {
    // 手前の線より手前（画面の下）は捨てる
    const nearY = L0.y + ((R0.y - L0.y) * (c.x - L0.x)) / (R0.x - L0.x || 1);
    if (c.y > nearY) return false;
    if (c.y < topY) return true;
    return side(L0, L1, c) * side(L0, L1, R0) >= 0 && side(R0, R1, c) * side(R0, R1, L0) >= 0;
  };
}

function cornersNormalized(fit: CourtFit, W: number, H: number): [number, number][] {
  const c = fit.corners;
  return [c.nearLeft, c.nearRight, c.farRight, c.farLeft].map((p) => [Math.round((p.x / W) * 10000) / 10000, Math.round((p.y / H) * 10000) / 10000]);
}

/**
 * 追跡の結果（RallyFrame.camera）があるとき：各コマの骨格を基準の座標へ写し（ボールは WebView で写し済み）、
 * 追えなかった区間（lostMinFrames コマ以上続いたもの）を camera_moved として返す。
 */
function followCamera(
  input: RallyFrames,
  refs: { trackH: Homography; courtH: Homography }[],
  config: RallyConfig,
): { frames: RallyFrame[]; excluded: { start: number; end: number; reason: 'camera_moved' }[]; camera: CameraTrack } {
  const { width: W, height: H } = input;
  const half = 0.5 / Math.max(1, input.fps);
  const frames: RallyFrame[] = [];
  const path: CameraTrack['frames'] = [];
  let maxMove = 0;
  for (const f of input.frames) {
    if (!f.camera) {
      frames.push(f);
      continue;
    }
    // 今のコマ → 基準のコマ（区間ごと）
    const { trackH: trackRef, courtH } = refs[Math.min(refs.length - 1, f.camera.seg ?? 0)];
    const G = relativeH(trackRef, f.camera.H);
    const Gi = G ? mat3Inv(G) : null;
    // コマ t のコート（絶対）：G⁻¹ · コート（基準のコマ）
    path.push({ t: f.t, H: Gi ? normalizeH(mat3Mul(Gi, courtH)).map((v) => +v.toPrecision(9)) : courtH, ok: f.camera.ok });
    if (G) {
      for (const p of [{ x: 0.1 * W, y: 0.5 * H }, { x: 0.9 * W, y: 0.5 * H }, { x: 0.5 * W, y: 0.95 * H }]) {
        const q = applyH(G, p);
        maxMove = Math.max(maxMove, Math.hypot(q.x - p.x, q.y - p.y));
      }
    }
    if (!f.poses || !G) {
      frames.push(f);
      continue;
    }
    const poses: PersonPose[] = f.poses.map((lm) =>
      lm.map((p) => {
        const q = applyH(G, { x: p.x * W, y: p.y * H });
        return { ...p, x: q.x / W, y: q.y / H };
      }),
    );
    frames.push({ ...f, poses });
  }
  // 追えなかった区間
  const excluded: { start: number; end: number; reason: 'camera_moved' }[] = [];
  let lostSec = 0;
  const cams = input.frames.filter((f) => f.camera);
  for (let k = 0; k < cams.length; ) {
    if (cams[k].camera!.ok) {
      k++;
      continue;
    }
    let e = k;
    while (e + 1 < cams.length && !cams[e + 1].camera!.ok) e++;
    const n = e - k + 1;
    if (n >= config.court.lostMinFrames) {
      const start = Math.max(0, cams[k].t - half);
      const end = Math.min(input.duration, cams[e].t + half);
      lostSec += end - start;
      const last = excluded[excluded.length - 1];
      if (last && start <= last.end + 0.2) last.end = end;
      else excluded.push({ start, end, reason: 'camera_moved' });
    }
    k = e + 1;
  }
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return {
    frames,
    excluded: excluded.map((x) => ({ ...x, start: r(x.start), end: r(x.end) })),
    camera: { frames: path, maxMovePx: Math.round(maxMove * 10) / 10, lostSec: r(lostSec) },
  };
}

/** 区間のコマかどうか（ほかの区間のコマは球・骨格を空にして、コマ番号はそのまま） */
function segOf(f: RallyFrame): number {
  return f.camera?.seg ?? 0;
}

type Analysis = Pick<RallyEngineResult, 'track' | 'events' | 'shots' | 'rallies'>;

function analyzeFrames(
  frames: RallyFrame[],
  fit: CourtFit | null,
  excludedRanges: { start: number; end: number; reason: 'camera_moved' }[],
  ctx: { config: RallyConfig; fps: number; width: number; height: number },
): Analysis {
  const { config, fps, width: W, height: H } = ctx;
  const keep = fit ? ballRegionFilter(fit, config.court.ballRegionMarginM) : undefined;
  const track = trackBall(frames, { config, fps, width: W, height: H, keep });
  const events = detectEvents(track, frames, { court: fit, fps, width: W, height: H, config });
  const { shots, rallies } = computeShots(events, track, frames, { court: fit, fps, width: W, height: H, excludedRanges, config });
  return { track, events, shots, rallies };
}

/**
 * 場面の切り替えで区間が分かれたとき：区間ごとに、その区間のコート（撮る位置・画角）で解析し、つなぐ。
 * 打球・ラリーは区間をまたがない（カットの前後は別のラリーとして数える）。通し番号はつけ直す。
 */
function analyzeSegments(
  frames: RallyFrame[],
  fits: CourtFit[],
  excludedRanges: { start: number; end: number; reason: 'camera_moved' }[],
  ctx: { config: RallyConfig; fps: number; width: number; height: number },
): Analysis {
  const points: Analysis['track']['points'] = frames.map(() => null);
  const segments: Analysis['track']['segments'] = [];
  const events: Analysis['events'] = [];
  const shots: Analysis['shots'] = [];
  const rallies: Analysis['rallies'] = [];
  let playerShots = 0;
  fits.forEach((fit, k) => {
    const mine = frames.map((f) => segOf(f) === k);
    if (!mine.some(Boolean)) return;
    const local = frames.map((f, j) => (mine[j] ? f : { i: f.i, t: f.t, balls: [] }));
    const a = analyzeFrames(local, fit, excludedRanges, ctx);
    a.track.points.forEach((p, j) => {
      if (mine[j]) points[j] = p;
    });
    segments.push(...a.track.segments.filter((g) => mine[g.start]));
    events.push(...a.events.filter((e) => mine[e.frame]));
    const rallyBase = rallies.length;
    const ids = new Map<number, number>();
    for (const r of a.rallies) {
      const idx = rallyBase + ids.size + 1;
      ids.set(r.index, idx);
      rallies.push({ ...r, index: idx });
    }
    for (const sh of a.shots) {
      if (!mine[sh.detail.hitFrame]) continue;
      shots.push({
        ...sh,
        rally: ids.get(sh.rally) ?? sh.rally + rallyBase,
        playerShotNo: sh.playerShotNo == null ? null : sh.playerShotNo + playerShots,
      });
    }
    playerShots += a.shots.filter((sh) => sh.by === 'self').length;
  });
  shots.forEach((sh, j) => (sh.seq = j + 1));
  events.sort((p, q) => p.t - q.t);
  return { track: { points, segments }, events, shots, rallies };
}

export function analyzeRally(input: RallyFrames, opts: AnalyzeRallyOptions = {}): RallyEngineResult {
  const config = opts.config ?? DEFAULT_RALLY_CONFIG;
  const { width: W, height: H, fps } = input;
  let court: CourtResult;
  if (opts.manualCorners) {
    const m = opts.manualCorners;
    const px = (p: { x: number; y: number }) => ({ x: p.x * W, y: p.y * H });
    court = courtFromCorners({ nearLeft: px(m.nearLeft), nearRight: px(m.nearRight), farLeft: px(m.farLeft), farRight: px(m.farRight) });
  } else {
    court = combineCourtSamples(input.courts ?? [], config, undefined, { width: W, height: H });
  }
  let fit = court.fit;
  // カメラを追跡したとき（WebView の followCamera）：ボールは冒頭のコート（courts の結合）の座標に写してある
  const followed = !!fit && !opts.manualCorners && input.frames.some((f) => f.camera);
  let frames = input.frames;
  let excludedRanges: { start: number; end: number; reason: 'camera_moved' }[] = [];
  let camera: CameraTrack | undefined;
  let segFits: CourtFit[] = [];
  if (followed && fit) {
    const ref = input.followRef;
    if (ref) {
      const Hi = invertH(ref.courtH);
      if (Hi) {
        fit = { ...fit, H: ref.courtH, Hinv: Hi, corners: cornersOf(ref.courtH) };
        court = { fit };
      }
    }
    const refs = ref?.segments?.length ? ref.segments : [{ trackH: ref?.trackH ?? fit.H, courtH: fit.H }];
    const fc = followCamera(input, refs, config);
    frames = fc.frames;
    excludedRanges = fc.excluded;
    camera = fc.camera;
    if (ref?.segments && ref.segments.length > 1) {
      const base = fit;
      segFits = ref.segments.map((sg, k) => {
        if (k === 0) return base;
        const Hi = invertH(sg.courtH);
        return Hi ? { ...base, H: sg.courtH, Hinv: Hi, corners: cornersOf(sg.courtH) } : base;
      });
      camera.segments = ref.segments.map((sg, k) => ({ start: k === 0 ? 0 : sg.t, courtH: segFits[k].H }));
    }
  } else {
    // 手ブレの補正をしたとき、球の座標は「基準のコマ」の座標。コートは冒頭の数コマの中央値なので、
    // それらのコマのずれの中央値だけホモグラフィを動かして基準のコマに合わせる
    if (fit && !opts.manualCorners && input.courts?.length) {
      const tMax = Math.max(...input.courts.map((c) => c.t)) + 1e-6;
      const sh = input.frames.filter((f) => f.t <= tMax).map((f) => f.shift ?? [0, 0]);
      if (sh.length) {
        const mx = median(sh.map((v) => v[0]));
        const my = median(sh.map((v) => v[1]));
        if (Math.abs(mx) > 1e-3 || Math.abs(my) > 1e-3) {
          const Hs = normalizeH(mat3Mul([1, 0, -mx, 0, 1, -my, 0, 0, 1], fit.H));
          const Hinv = invertH(Hs);
          if (Hinv) fit = { ...fit, H: Hs, Hinv, corners: cornersOf(Hs) };
          court = { fit };
        }
      }
    }
    excludedRanges = fit ? cameraMovedRanges(input.courtChecks ?? [], input.duration, config) : [];
  }
  const ctx = { config, fps, width: W, height: H };
  const raw = segFits.length > 1 ? analyzeSegments(frames, segFits, excludedRanges, ctx) : analyzeFrames(frames, fit, excludedRanges, ctx);
  const { track, events } = raw;
  // ラリーごとの品質（同じ側の打球が続く割合）。何球目もここで数え直す（区間をまたいだ通し番号）
  const { shots, rallies } = applyRallyQuality(raw.shots, raw.rallies, config);
  const summary = summarizeRally(shots, rallies, config);
  return {
    engineVersion: RALLY_ENGINE_VERSION,
    court: { result: court, corners: fit ? cornersNormalized(fit, W, H) : null, excludedRanges },
    rallies,
    shots,
    summary,
    track,
    events,
    width: W,
    height: H,
    fps,
    ...(camera ? { camera } : {}),
  };
}

/**
 * 基準の座標（track・events・shot.detail の画像座標、解析フレームの px）の点を、時刻 t のコマの画像座標に直す。
 * カメラを追跡していなければそのまま返す。再生中のコマに軌跡・着地点を重ねるとき用。
 */
export function frameImagePoint(result: Pick<RallyEngineResult, 'camera' | 'court'>, t: number, p: Pt): Pt {
  const H = cameraAt(result, t);
  const ref = segmentCourtAt(result, t) ?? result.court.result.fit?.H;
  if (!H || !ref) return p;
  const G = relativeH(H, ref);
  return G ? applyH(G, p) : p;
}

/** 時刻 t を含む区間の「基準の座標」のコート（区間が分かれていなければ null） */
function segmentCourtAt(result: Pick<RallyEngineResult, 'camera'>, t: number): Homography | null {
  const sg = result.camera?.segments;
  if (!sg?.length) return null;
  let H = sg[0].courtH;
  for (const s of sg) if (s.start <= t + 1e-6) H = s.courtH;
  return H;
}

/** 時刻 t のコマの「コート座標 → 解析フレームの px」。追跡していなければ冒頭のコート（無ければ null） */
export function cameraAt(result: Pick<RallyEngineResult, 'camera' | 'court'>, t: number): Homography | null {
  const fr = result.camera?.frames;
  if (!fr?.length) return result.court.result.fit?.H ?? null;
  let lo = 0;
  let hi = fr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fr[mid].t <= t + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  return fr[lo].H;
}

/** 時刻 t のコマでのシングルスコートの四隅（正規化座標、手前左→手前右→奥右→奥左）。court.corners のコマごと版 */
export function courtCornersAt(result: Pick<RallyEngineResult, 'camera' | 'court' | 'width' | 'height'>, t: number): [number, number][] | null {
  const H = cameraAt(result, t);
  if (!H) return null;
  const c = cornersOf(H);
  return [c.nearLeft, c.nearRight, c.farRight, c.farLeft].map((p) => [Math.round((p.x / result.width) * 10000) / 10000, Math.round((p.y / result.height) * 10000) / 10000]);
}
