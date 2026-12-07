/**
 * 解析エンジンの入口: PoseTrack ＋ 撮影条件 ＋ rules.json → 結果。
 *
 *   平滑化（欠損補間・ローパス）→ フェーズ推定 → 指標計算 → ルール判定 → 総合・注目フレーム・信頼度
 */
import { computeChain } from './kinematics';
import { computeMetrics } from './metrics';
import { estimatePhases } from './phases';
import { judgeRule, LEVEL_SEVERITY, sortJudgements, worstLevel } from './rules';
import { prepareTrack } from './smoothing';
import type {
  AnalysisConfidence,
  AnalysisResult,
  AnalyzeOptions,
  ConfidenceNote,
  Conditions,
  KeyFrame,
  Level,
  PoseTrack,
  RuleJudgement,
  RulesFile,
} from './types';

export const ENGINE_VERSION = '0.2.0';
export const DEFAULT_MIN_GLOBAL_CONFIDENCE = 0.4;
/** 信頼度の段階（product-spec・CEO 決定：高 0.75 以上、中 0.6 以上） */
export const CONFIDENCE_HIGH = 0.75;
export const CONFIDENCE_MEDIUM = 0.6;

export function confidenceLevelOf(score: number): AnalysisConfidence['level'] {
  return score >= CONFIDENCE_HIGH ? 'high' : score >= CONFIDENCE_MEDIUM ? 'medium' : 'low';
}

export class AnalysisError extends Error {
  constructor(
    public code: 'empty_track' | 'no_person' | 'phase_not_found',
    message: string,
  ) {
    super(message);
  }
}

export function analyzeSwing(
  track: PoseTrack,
  conditions: Conditions,
  rules: RulesFile,
  options: AnalyzeOptions = {},
): AnalysisResult {
  if (!track.frames.length) throw new AnalysisError('empty_track', 'PoseTrack にコマがありません');
  const p = prepareTrack(track, options);
  if (!p.detected.some(Boolean)) throw new AnalysisError('no_person', '人物が見つかったコマがありません');

  const phases = estimatePhases(p, conditions, options.impactFrame);
  if (!phases) throw new AnalysisError('phase_not_found', '打球の場面を決められません');

  const chain = computeChain(p, conditions, phases);
  const metrics = computeMetrics(p, conditions, phases, chain);

  // 信頼度
  const pc = metrics.pose_confidence;
  const score = typeof pc.value === 'number' ? pc.value : 0;
  const minGlobal = options.minGlobalConfidence ?? DEFAULT_MIN_GLOBAL_CONFIDENCE;
  const suppressed = score < minGlobal;
  const notes: ConfidenceNote[] = [];
  const meanVisibility = Number(pc.details?.meanVisibility ?? 0);
  const missingRate = Number(pc.details?.missingRate ?? 1);
  if (p.fps < 59) notes.push('low_fps');
  if (missingRate > 0.2) notes.push('many_missing_frames');
  if (meanVisibility < 0.6) notes.push('low_visibility');
  if (!p.worldAvailable) notes.push('no_world_landmarks');
  if (p.t[p.n - 1] - p.t[0] < 0.5) notes.push('short_track');
  if (phases.impactSource === 'manual') notes.push('impact_manual');
  const confidence: AnalysisConfidence = {
    score,
    level: confidenceLevelOf(score),
    meanVisibility,
    missingRate,
    fps: Math.round(p.fps * 100) / 100,
    notes,
    suppressed,
  };

  // 判定
  const applicable = rules.rules.filter((r) => r.strokes.includes(conditions.stroke));
  const judgements = applicable.map((r) => judgeRule(r, metrics, conditions, suppressed));
  const injuryRisks = sortJudgements(judgements.filter((j) => j.category === 'injury'));
  const efficiency = sortJudgements(judgements.filter((j) => j.category === 'efficiency'));
  const counts: Record<Level, number> = { ok: 0, caution: 0, alert: 0, unknown: 0 };
  for (const j of judgements) counts[j.level]++;
  const injuryLevel = worstLevel(injuryRisks.map((j) => j.level));
  const efficiencyLevel = worstLevel(efficiency.map((j) => j.level));

  return {
    engineVersion: ENGINE_VERSION,
    rulesVersion: rules.version,
    conditions,
    overall: { level: worstLevel([injuryLevel, efficiencyLevel]), injuryLevel, efficiencyLevel, counts },
    injuryRisks,
    efficiency,
    chain: {
      status: chain.status,
      reason: chain.reason,
      segments: chain.segments,
      orderScore: chain.orderScore,
      gapsMs: chain.gapsMs,
      gainRatios: chain.gainRatios,
      armDominance: chain.armDominance,
      series: chain.series,
      window: chain.window,
    },
    phases,
    keyFrames: buildKeyFrames(p.t, phases.impactFrame, phases.loadingEndFrame, metrics, judgements),
    metrics,
    confidence,
  };
}

function buildKeyFrames(
  t: number[],
  impact: number,
  loadingEnd: number,
  metrics: AnalysisResult['metrics'],
  judgements: RuleJudgement[],
): KeyFrame[] {
  const map = new Map<number, KeyFrame>();
  const get = (frame: number) => {
    let k = map.get(frame);
    if (!k) {
      k = { frame, t: t[frame], kinds: [], metrics: [], ruleIds: [], level: 'unknown' };
      map.set(frame, k);
    }
    return k;
  };
  get(loadingEnd).kinds.push('loading_end');
  get(impact).kinds.push('impact');
  for (const j of judgements) {
    if (j.frame == null || (j.level !== 'caution' && j.level !== 'alert')) continue;
    const k = get(j.frame);
    if (!k.kinds.includes('metric') && j.frame !== impact && j.frame !== loadingEnd) k.kinds.push('metric');
    if (!k.metrics.includes(j.metric)) k.metrics.push(j.metric);
    k.ruleIds.push(j.ruleId);
    // 確かめ待ち（参考）のルールは、コマ送りの注意・要確認の印の色にしない
    if (j.pendingVerification) continue;
    if (LEVEL_SEVERITY[j.level] > LEVEL_SEVERITY[k.level]) k.level = j.level;
  }
  // 打球・トロフィーのコマで値を読んだ指標も載せておく（判定が ok でも、その場面を見る理由になる）
  for (const m of Object.values(metrics)) {
    if (m.frame == null || m.status !== 'measured') continue;
    const k = map.get(m.frame);
    if (k && !k.metrics.includes(String(m.id))) k.metrics.push(String(m.id));
  }
  for (const k of map.values()) {
    if (k.level === 'unknown' && k.ruleIds.length === 0) {
      const hasOk = judgements.some((j) => j.frame === k.frame && j.level === 'ok');
      if (hasOk) k.level = 'ok';
    }
  }
  return [...map.values()].sort((a, b) => a.frame - b.frame);
}
