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
import { applyH, invertH, mat3Mul, median, normalizeH } from './geometry';
import { computeShots } from './metrics';
import { summarizeRally } from './summary';
import { trackBall } from './track';
import type { BallCandidate, CourtCorners, CourtFit, CourtResult, RallyEngineResult, RallyFrames } from './types';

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
  // 手ブレの補正をしたとき、球の座標は「基準のコマ」の座標。コートは冒頭の数コマの中央値なので、
  // それらのコマのずれの中央値だけホモグラフィを動かして基準のコマに合わせる
  if (fit && !opts.manualCorners && input.courts?.length) {
    const tMax = Math.max(...input.courts.map((c) => c.t)) + 1e-6;
    const sh = input.frames.filter((f) => f.t <= tMax).map((f) => f.shift ?? [0, 0]);
    if (sh.length) {
      const mx = median(sh.map((v) => v[0]));
      const my = median(sh.map((v) => v[1]));
      if (Math.abs(mx) > 1e-3 || Math.abs(my) > 1e-3) {
        const H = normalizeH(mat3Mul([1, 0, -mx, 0, 1, -my, 0, 0, 1], fit.H));
        const Hinv = invertH(H);
        if (Hinv) fit = { ...fit, H, Hinv, corners: cornersOf(H) };
        court = { fit };
      }
    }
  }
  const excludedRanges = fit ? cameraMovedRanges(input.courtChecks ?? [], input.duration, config) : [];
  const keep = fit ? ballRegionFilter(fit, config.court.ballRegionMarginM) : undefined;
  const track = trackBall(input.frames, { config, fps, width: W, keep });
  const events = detectEvents(track, input.frames, { court: fit, fps, width: W, height: H, config });
  const { shots, rallies } = computeShots(events, track, input.frames, { court: fit, fps, width: W, height: H, excludedRanges, config });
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
  };
}
