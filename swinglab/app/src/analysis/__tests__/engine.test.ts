import { describe, expect, it } from 'vitest';

import { analyzeSwing, AnalysisError } from '../engine';
import { parseRules } from '../rules';
import type { AnalysisResult, Conditions, MetricValue, PoseTrack } from '../types';
import rulesFixture from './fixtures/rules.fixture.json';
import {
  armOnlyServe,
  backhandOne,
  idealServe,
  serveState,
  stiffKneeServe,
  synthTrack,
  TROPHY_T,
} from './fixtures/synth';

const rules = parseRules(rulesFixture);
const SERVE_SIDE: Conditions = { stroke: 'serve', hand: 'right', view: 'side' };
const SERVE_BACK: Conditions = { stroke: 'serve', hand: 'right', view: 'back' };

const num = (m: MetricValue): number => {
  expect(m.status).toBe('measured');
  expect(typeof m.value).toBe('number');
  return m.value as number;
};
const arr = (m: MetricValue): number[] => {
  expect(m.status).toBe('measured');
  expect(Array.isArray(m.value)).toBe(true);
  return m.value as number[];
};
const judgement = (r: AnalysisResult, id: string) => {
  const j = [...r.injuryRisks, ...r.efficiency].find((x) => x.ruleId === id);
  if (!j) throw new Error(`rule ${id} not judged`);
  return j;
};
const tOf = (r: AnalysisResult, frame: number) => frame / 60;

describe('理想的な運動連鎖のサーブ（真横・60fps）', () => {
  const r = analyzeSwing(idealServe(), SERVE_SIDE, rules);

  it('打球（手首速度最大）とトロフィー（前膝の最大屈曲）を見つける', () => {
    // 合成データでは肘の伸展の速さが最大になる 1.35s 付近で手首速度が最大
    expect(Math.abs(tOf(r, r.phases.impactFrame) - 1.35)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(tOf(r, r.phases.loadingEndFrame) - TROPHY_T)).toBeLessThanOrEqual(0.05);
    expect(r.phases.impactSource).toBe('auto');
    const ids = r.phases.ranges.map((x) => x.id);
    expect(ids).toEqual(['ready', 'loading', 'acceleration', 'impact', 'follow_through']);
    // 場面は隙間なく並ぶ
    for (let i = 1; i < r.phases.ranges.length; i++) {
      expect(r.phases.ranges[i].startFrame).toBe(r.phases.ranges[i - 1].endFrame + 1);
    }
  });

  it('膝の屈曲と伸展（2D）', () => {
    expect(num(r.metrics.front_knee_flexion_max)).toBeGreaterThan(42);
    expect(num(r.metrics.front_knee_flexion_max)).toBeLessThan(55);
    expect(r.metrics.front_knee_flexion_max.source).toBe('2d');
    expect(num(r.metrics.knee_extension_range)).toBeGreaterThan(35);
  });

  it('骨盤→体幹→上腕→前腕→手 の順にピークが来る', () => {
    expect(r.chain.status).toBe('measured');
    expect(num(r.metrics.sequence_order_score)).toBe(1);
    const gaps = arr(r.metrics.sequence_gap_ms);
    expect(gaps).toHaveLength(4);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(0);
    const gains = arr(r.metrics.speed_gain_ratio);
    for (const g of gains) expect(g).toBeGreaterThan(1);
    const peaks = r.chain.segments.map((s) => s.peakT as number);
    expect(peaks).toEqual([...peaks].sort((a, b) => a - b));
  });

  it('真横では体幹の左右傾きは unknown、肩外転はワールド座標で測る', () => {
    expect(r.metrics.trunk_lateral_tilt_max.status).toBe('unknown');
    expect(r.metrics.trunk_lateral_tilt_max.reason).toBe('view_not_supported');
    expect(r.metrics.shoulder_abduction_at_impact.source).toBe('world');
    expect(r.metrics.hip_shoulder_separation_max.source).toBe('world');
  });

  it('判定: 膝・順序・受け渡しは ok、測れないルールは unknown', () => {
    expect(judgement(r, 't_knee').level).toBe('ok');
    expect(judgement(r, 't_order').level).toBe('ok');
    expect(judgement(r, 't_gain').level).toBe('ok');
    expect(judgement(r, 't_tilt').level).toBe('unknown');
    expect(judgement(r, 't_tilt').reason).toBe('view_not_supported');
    expect(judgement(r, 't_unknown_metric').reason).toBe('not_implemented');
    // ストロークが違うルールは対象外
    expect(() => judgement(r, 't_bh_elbow')).toThrow();
    expect(r.confidence.suppressed).toBe(false);
    expect(r.confidence.level).toBe('high');
  });

  it('注目フレームに打球とトロフィーが入る', () => {
    const kinds = r.keyFrames.flatMap((k) => k.kinds);
    expect(kinds).toContain('impact');
    expect(kinds).toContain('loading_end');
    const imp = r.keyFrames.find((k) => k.kinds.includes('impact'))!;
    expect(imp.frame).toBe(r.phases.impactFrame);
    expect(imp.metrics).toContain('elbow_flexion_at_impact');
  });

  it('結果は JSON にできる（共有・保存用）', () => {
    const back = JSON.parse(JSON.stringify(r));
    expect(back.overall.level).toBe(r.overall.level);
  });
});

describe('順序が崩れた腕打ちのサーブ', () => {
  const ideal = analyzeSwing(idealServe(), SERVE_SIDE, rules);
  const r = analyzeSwing(armOnlyServe(), SERVE_SIDE, rules);

  it('順序スコアが下がり、判定が alert になる', () => {
    expect(num(r.metrics.sequence_order_score)).toBeLessThanOrEqual(0.6);
    expect(judgement(r, 't_order').level).toBe('alert');
    expect(r.overall.efficiencyLevel).toBe('alert');
  });

  it('体幹のピークが前腕より後に来る（負の間隔がある）', () => {
    const seg = Object.fromEntries(r.chain.segments.map((s) => [s.id, s.peakT as number]));
    expect(seg.trunk).toBeGreaterThan(seg.forearm);
    expect(Math.min(...arr(r.metrics.sequence_gap_ms))).toBeLessThan(0);
  });

  it('腕打ちの度合いが理想より高い', () => {
    const a = num(r.metrics.arm_dominance_index);
    const b = num(ideal.metrics.arm_dominance_index);
    expect(a).toBeGreaterThan(b + 0.15);
    expect(judgement(r, 't_arm').level).not.toBe('ok');
    expect(judgement(ideal, 't_arm').level).toBe('ok');
  });

  it('骨盤と肩の回転差が理想より小さい', () => {
    expect(num(r.metrics.hip_shoulder_separation_max)).toBeLessThan(num(ideal.metrics.hip_shoulder_separation_max));
  });
});

describe('膝を曲げないサーブ', () => {
  const r = analyzeSwing(stiffKneeServe(), SERVE_SIDE, rules);

  it('前膝の屈曲が小さく alert', () => {
    expect(num(r.metrics.front_knee_flexion_max)).toBeLessThan(10);
    expect(judgement(r, 't_knee').level).toBe('alert');
    expect(r.overall.injuryLevel).toBe('alert');
    expect(r.injuryRisks[0].level).toBe('alert'); // 重い順に並ぶ
  });

  it('膝で決められないときはトスの手が一番高いコマをトロフィーにする', () => {
    expect(Math.abs(tOf(r, r.phases.loadingEndFrame) - TROPHY_T)).toBeLessThanOrEqual(0.12);
  });

  it('判定に使った値のコマが注目フレームに入る', () => {
    const j = judgement(r, 't_knee');
    const k = r.keyFrames.find((x) => x.frame === j.frame);
    expect(k?.ruleIds).toContain('t_knee');
    expect(k?.level).toBe('alert');
  });
});

describe('真後ろから撮ったサーブ', () => {
  const r = analyzeSwing(idealServe({ view: 'back' }), SERVE_BACK, rules);

  it('体幹の左右傾きを 2D で測る（合成値 25°）', () => {
    const v = num(r.metrics.trunk_lateral_tilt_max);
    expect(v).toBeGreaterThan(21);
    expect(v).toBeLessThan(30);
    expect(r.metrics.trunk_lateral_tilt_max.source).toBe('2d');
    expect(judgement(r, 't_tilt').level).toBe('caution');
  });

  it('真後ろでは体幹の反りは unknown、膝はワールド座標で測る', () => {
    expect(r.metrics.trunk_extension_max.reason).toBe('view_not_supported');
    expect(r.metrics.front_knee_flexion_max.source).toBe('world');
    expect(num(r.metrics.front_knee_flexion_max)).toBeGreaterThan(42);
    // 膝のルールは side のみ
    expect(judgement(r, 't_knee').reason).toBe('view_not_supported');
  });

  it('運動連鎖は撮影方向によらず同じ（ワールド座標）', () => {
    const side = analyzeSwing(idealServe(), SERVE_SIDE, rules);
    expect(num(r.metrics.sequence_order_score)).toBe(num(side.metrics.sequence_order_score));
  });

  it('トロフィーで肘が下がると elbow_below_shoulder_at_trophy が大きくなる', () => {
    const drop = analyzeSwing(idealServe({ view: 'back' }, { trophyAbduction: 50 }), SERVE_BACK, rules);
    const a = num(drop.metrics.elbow_below_shoulder_at_trophy);
    const b = num(r.metrics.elbow_below_shoulder_at_trophy);
    expect(a).toBeGreaterThan(0.1);
    expect(b).toBeLessThan(0);
  });

  it('打球時の肩外転（2D）', () => {
    expect(num(r.metrics.shoulder_abduction_at_impact)).toBeGreaterThan(150);
    const low = analyzeSwing(idealServe({ view: 'back' }, { impactAbduction: 100 }), SERVE_BACK, rules);
    expect(num(low.metrics.shoulder_abduction_at_impact)).toBeLessThan(num(r.metrics.shoulder_abduction_at_impact) - 30);
  });
});

describe('体幹の反り（真横）', () => {
  // 体が打つ方向を向いたまま後ろへ反る（真横のカメラの面に反りが乗る）合成データ
  const lean = (ext: number) =>
    synthTrack((t) => ({ ...serveState({ trunkExtensionMax: ext })(t), trunkYaw: 0, pelvisYaw: 0 }));
  it('反りの量に応じて値が変わる', () => {
    const a = num(analyzeSwing(lean(30), SERVE_SIDE, rules).metrics.trunk_extension_max);
    const b = num(analyzeSwing(lean(10), SERVE_SIDE, rules).metrics.trunk_extension_max);
    expect(a).toBeGreaterThan(25);
    expect(a).toBeLessThan(35);
    expect(b).toBeLessThan(15);
  });
});

describe('片手バックハンド', () => {
  const cond: Conditions = { stroke: 'backhand_one', hand: 'right', view: 'side' };
  it('肘から出る打ち方は wrist_lead_at_impact が大きい', () => {
    const good = analyzeSwing(backhandOne(), cond, rules);
    const bad = analyzeSwing(backhandOne({}, { elbowFlexAtImpact: 50 }), cond, rules);
    expect(num(good.metrics.wrist_lead_at_impact)).toBeLessThan(0.15);
    expect(num(bad.metrics.wrist_lead_at_impact)).toBeGreaterThan(0.3);
    expect(judgement(good, 't_bh_elbow').level).toBe('ok');
    expect(judgement(bad, 't_bh_elbow').level).toBe('alert');
    expect(num(bad.metrics.elbow_flexion_at_impact)).toBeGreaterThan(num(good.metrics.elbow_flexion_at_impact) + 30);
  });
  it('バックスイングの終わりを打球の前に見つける', () => {
    const r = analyzeSwing(backhandOne(), cond, rules);
    expect(r.phases.loadingEndFrame).toBeLessThan(r.phases.impactFrame);
    expect(tOf(r, r.phases.impactFrame) - tOf(r, r.phases.loadingEndFrame)).toBeLessThan(0.5);
  });
});

describe('ノイズ・欠損・条件の違い', () => {
  const clean = analyzeSwing(idealServe(), SERVE_SIDE, rules);

  it('ノイズと欠損コマがあっても結果が大きくぶれない', () => {
    const drop = [30, 31, 32, 70, 100];
    const r = analyzeSwing(idealServe({ noisePx: 3, noiseWorld: 0.01, dropFrames: drop, seed: 7 }), SERVE_SIDE, rules);
    expect(Math.abs(num(r.metrics.front_knee_flexion_max) - num(clean.metrics.front_knee_flexion_max))).toBeLessThan(6);
    expect(num(r.metrics.sequence_order_score)).toBeGreaterThanOrEqual(0.8);
    expect(Math.abs(r.phases.impactFrame - clean.phases.impactFrame)).toBeLessThanOrEqual(3);
    expect(r.confidence.score).toBeLessThan(clean.confidence.score);
  });

  it('可視度が低いと判定を出さない（すべて unknown）', () => {
    const r = analyzeSwing(idealServe({ visibility: 0.35 }), SERVE_SIDE, rules);
    expect(r.confidence.suppressed).toBe(true);
    expect(r.overall.level).toBe('unknown');
    for (const j of [...r.injuryRisks, ...r.efficiency]) expect(j.level).toBe('unknown');
    expect(r.confidence.notes).toContain('low_visibility');
  });

  it('ルールごとの minConfidence 未満は unknown（low_confidence）', () => {
    const r = analyzeSwing(idealServe({ visibility: 0.55 }), SERVE_SIDE, rules);
    expect(r.confidence.suppressed).toBe(false);
    expect(judgement(r, 't_knee').level).toBe('unknown');
    expect(judgement(r, 't_knee').reason).toBe('low_confidence');
    expect(judgement(r, 't_knee').value).not.toBeNull();
  });

  it('ワールド座標がなければ運動連鎖は unknown、2D の指標は測る', () => {
    const r = analyzeSwing(idealServe({ noWorld: true }), SERVE_SIDE, rules);
    expect(r.chain.status).toBe('unknown');
    expect(r.chain.reason).toBe('no_world_landmarks');
    expect(r.metrics.sequence_order_score.reason).toBe('no_world_landmarks');
    expect(num(r.metrics.front_knee_flexion_max)).toBeGreaterThan(40);
    expect(r.confidence.notes).toContain('no_world_landmarks');
    // 2D の手首速度でも打球を見つける
    expect(Math.abs(r.phases.impactFrame - clean.phases.impactFrame)).toBeLessThanOrEqual(4);
  });

  it('打球コマを手で直せる', () => {
    const r = analyzeSwing(idealServe(), SERVE_SIDE, rules, { impactFrame: 85 });
    expect(r.phases.impactFrame).toBe(85);
    expect(r.phases.impactSource).toBe('manual');
    expect(r.confidence.notes).toContain('impact_manual');
  });

  it('左利きでも同じ結果になる', () => {
    const r = analyzeSwing(idealServe({ hand: 'left' }), { ...SERVE_SIDE, hand: 'left' }, rules);
    expect(num(r.metrics.sequence_order_score)).toBe(1);
    expect(Math.abs(num(r.metrics.front_knee_flexion_max) - num(clean.metrics.front_knee_flexion_max))).toBeLessThan(1);
    expect(r.phases.impactFrame).toBe(clean.phases.impactFrame);
  });

  it('30fps でも動き、信頼度は下がる。60fps 専用の指標は unknown', () => {
    const r = analyzeSwing(idealServe({ fps: 30 }), SERVE_SIDE, rules);
    expect(r.confidence.notes).toContain('low_fps');
    expect(r.metrics.sequence_order_score.confidence).toBeLessThan(clean.metrics.sequence_order_score.confidence);
    expect(num(r.metrics.sequence_order_score)).toBeGreaterThanOrEqual(0.8);
    expect(r.metrics.trunk_peak_to_impact_ms.reason).toBe('low_fps');
    expect(clean.metrics.trunk_peak_to_impact_ms.status).toBe('measured');
  });

  it('空のトラック・人物なしはエラー', () => {
    const empty: PoseTrack = { fps: 30, width: 100, height: 100, frames: [] };
    expect(() => analyzeSwing(empty, SERVE_SIDE, rules)).toThrow(AnalysisError);
    const none: PoseTrack = { fps: 30, width: 100, height: 100, frames: [{ t: 0, landmarks: [] }, { t: 0.033, landmarks: [] }] };
    expect(() => analyzeSwing(none, SERVE_SIDE, rules)).toThrow(/人物/);
  });
});
