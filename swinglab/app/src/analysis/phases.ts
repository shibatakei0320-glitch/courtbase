/**
 * 場面（フェーズ）の推定。
 *   打球 = 利き手の手首速度が最大のコマ（ユーザーが手で直せる）
 *   loading の終わり = サーブ: トロフィー（前膝の屈曲が最大。膝をほとんど曲げない場合はトスの手が一番高いコマ）
 *                      ストローク: バックスイングの終わり（打球前で手首速度が最小のコマ）
 *   loading の始まり = loading の終わりより前で、手首がほぼ止まっている最後のコマ
 */
import { frontLegSide, sideJoints } from './landmarks';
import { argMax, argMin, isFinite2 } from './math';
import { kneeFlexion, kneeSource, wristSpeed } from './signals';
import type { PreparedTrack } from './smoothing';
import type { Conditions, PhaseId, PhaseRange, Phases } from './types';

/** 区間内で「最小値＋許容幅」以下になる最後のコマ（止まっている区間が続くときはその終わり＝動き出す直前を選ぶ） */
export function lastNearMin(values: number[], start: number, end: number, tolerance: number): number {
  const k = argMin(values, start, end);
  if (k < 0) return -1;
  const limit = values[k] + Math.max(0, tolerance);
  let last = k;
  for (let i = k; i <= Math.min(values.length - 1, end); i++) if (Number.isFinite(values[i]) && values[i] <= limit) last = i;
  return last;
}

const other = (h: 'left' | 'right') => (h === 'right' ? 'left' : 'right');

export function estimatePhases(p: PreparedTrack, cond: Conditions, impactOverride?: number): Phases | null {
  if (p.n < 3) return null;
  const { speed, unit } = wristSpeed(p, cond.hand);
  const sec = (s: number) => Math.max(1, Math.round(s * p.fps));

  let impact: number;
  let impactSource: 'auto' | 'manual' = 'auto';
  if (impactOverride != null && impactOverride >= 0 && impactOverride < p.n) {
    impact = Math.round(impactOverride);
    impactSource = 'manual';
  } else {
    impact = argMax(speed);
    if (impact < 0) return null;
  }

  // loading の終わり
  let loadEnd = -1;
  const lo = Math.max(0, impact - sec(1.5));
  const hi = impact - sec(0.05);
  if (cond.stroke === 'serve') {
    const src = kneeSource(p, cond.view) ?? '2d';
    const flex = kneeFlexion(p, frontLegSide(cond.stroke, cond.hand), src);
    const k = argMax(flex, lo, hi);
    const window = flex.slice(lo, Math.max(lo, hi) + 1).filter(Number.isFinite);
    const range = window.length ? Math.max(...window) - Math.min(...window) : 0;
    if (k >= 0 && range >= 10) {
      loadEnd = k;
    } else {
      // トスの手（利き手の反対）の手首が一番高い（y が最小）コマ
      const toss = sideJoints(other(cond.hand)).wrist;
      const ys = p.img.map((g) => (isFinite2(g[toss]) ? g[toss].y : NaN));
      loadEnd = lastNearMin(ys, lo, hi, 0.01 * p.height);
    }
  } else {
    loadEnd = lastNearMin(speed, Math.max(0, impact - sec(1.2)), impact - sec(0.08), 0.05 * speed[impact]);
  }
  if (loadEnd < 0 || loadEnd >= impact) loadEnd = Math.max(0, impact - sec(0.3));

  // loading の始まり
  const peak = speed[impact];
  let loadStart = -1;
  for (let i = loadEnd - sec(0.15); i >= 0; i--) {
    if (Number.isFinite(speed[i]) && speed[i] < 0.1 * peak) {
      loadStart = i;
      break;
    }
  }
  if (loadStart < 0) loadStart = Math.max(0, loadEnd - sec(1.0));
  loadStart = Math.min(loadStart, loadEnd);

  const ranges: PhaseRange[] = [];
  const push = (id: PhaseId, s: number, e: number) => {
    if (e < s) return;
    ranges.push({ id, startFrame: s, endFrame: e, startT: p.t[s], endT: p.t[e] });
  };
  push('ready', 0, loadStart - 1);
  push('loading', loadStart, loadEnd);
  push('acceleration', loadEnd + 1, impact - 1);
  push('impact', impact, impact);
  push('follow_through', impact + 1, p.n - 1);

  return {
    ranges,
    impactFrame: impact,
    loadingEndFrame: loadEnd,
    loadingStartFrame: loadStart,
    impactSource,
    wristSpeed: speed,
    wristSpeedUnit: unit,
  };
}
