import { describe, expect, it } from 'vitest';

import { defaultRules } from '../defaultRules';
import { analyzeSwing } from '../engine';
import { METRIC_UNITS } from '../metrics';
import { aggregateValue, judgeRule, levelFor, parseRules, RulesFormatError, worstLevel } from '../rules';
import { fillGaps, lowpass } from '../smoothing';
import type { MetricValue, PoseTrack, Rule } from '../types';
import { idealServe } from './fixtures/synth';

describe('欠損補間', () => {
  it('短い欠損は線形補間、長い欠損はそのまま', () => {
    const v = [0, 1, NaN, 3, NaN, NaN, NaN, NaN, 8];
    const out = fillGaps(v, 2);
    expect(out[2]).toBeCloseTo(2);
    expect(Number.isNaN(out[5])).toBe(true);
  });
  it('端の欠損は近い値で埋める（maxGap まで）', () => {
    expect(fillGaps([NaN, 5, 6, NaN], 1)).toEqual([5, 5, 6, 6]);
  });
});

describe('ローパス（ゼロ位相 Butterworth）', () => {
  const fs = 60;
  const n = 120;
  it('一定値・直線はそのまま通す', () => {
    const lin = Array.from({ length: n }, (_, i) => 2 + 0.1 * i);
    const out = lowpass(lin, 8, fs);
    for (let i = 0; i < n; i++) expect(out[i]).toBeCloseTo(lin[i], 3);
  });
  it('遮断周波数より高い成分を減らし、低い成分はほぼ残す（位相ずれなし）', () => {
    const low = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 1.5 * i) / fs));
    const high = Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 25 * i) / fs));
    const out = lowpass(low.map((x, i) => x + high[i]), 8, fs);
    let err = 0;
    for (let i = 10; i < n - 10; i++) err = Math.max(err, Math.abs(out[i] - low[i]));
    expect(err).toBeLessThan(0.08);
  });
  it('NaN の区間をまたがない', () => {
    const v = [1, 1, 1, 1, 1, NaN, 5, 5, 5, 5, 5];
    const out = lowpass(v, 8, fs);
    expect(Number.isNaN(out[5])).toBe(true);
    expect(out[0]).toBeCloseTo(1);
    expect(out[10]).toBeCloseTo(5);
  });
});

describe('判定', () => {
  const rule: Rule = {
    id: 'r',
    strokes: ['serve'],
    views: ['side'],
    category: 'injury',
    bodyRegion: 'knee',
    metric: 'front_knee_flexion_max',
    direction: 'below',
    caution: 15,
    alert: 10,
    minConfidence: 0.6,
    evidence: [],
    literatureFinding: '',
    appThresholdRationale: '',
    coachingCue: '',
  };
  const metric = (value: number | number[], confidence = 0.9): MetricValue => ({
    id: 'front_knee_flexion_max',
    unit: 'deg',
    value,
    status: 'measured',
    confidence,
    frame: 3,
    t: 0.1,
  });

  it('below / above と境界', () => {
    expect(levelFor(20, rule)).toBe('ok');
    expect(levelFor(15, rule)).toBe('caution');
    expect(levelFor(10, rule)).toBe('alert');
    const above = { direction: 'above' as const, caution: 25, alert: 35 };
    expect(levelFor(24.9, above)).toBe('ok');
    expect(levelFor(25, above)).toBe('caution');
    expect(levelFor(40, above)).toBe('alert');
    expect(levelFor(NaN, above)).toBe('unknown');
  });

  it('配列の指標は悪い側で集約（index / aggregate で上書きできる）', () => {
    expect(aggregateValue([1.3, 0.8, 1.5], { direction: 'below' })).toBe(0.8);
    expect(aggregateValue([1.3, 0.8, 1.5], { direction: 'above' })).toBe(1.5);
    expect(aggregateValue([1.3, 0.8, 1.5], { direction: 'below', index: 2 })).toBe(1.5);
    expect(aggregateValue([1, 2, 3], { direction: 'below', aggregate: 'mean' })).toBe(2);
  });

  it('撮影方向・信頼度・未実装', () => {
    const cond = { stroke: 'serve' as const, hand: 'right' as const, view: 'side' as const };
    expect(judgeRule(rule, { front_knee_flexion_max: metric(5) }, cond, false).level).toBe('alert');
    expect(judgeRule(rule, { front_knee_flexion_max: metric(5) }, { ...cond, view: 'back' }, false).reason).toBe('view_not_supported');
    const low = judgeRule(rule, { front_knee_flexion_max: metric(5, 0.5) }, cond, false);
    expect(low.level).toBe('unknown');
    expect(low.reason).toBe('low_confidence');
    expect(judgeRule(rule, {}, cond, false).reason).toBe('not_implemented');
    expect(judgeRule(rule, { front_knee_flexion_max: metric(5) }, cond, true).reason).toBe('global_low_confidence');
    const j = judgeRule(rule, { front_knee_flexion_max: metric(12) }, cond, false);
    expect(j).toMatchObject({ level: 'caution', value: 12, frame: 3, t: 0.1 });
  });

  it('一番重い判定', () => {
    expect(worstLevel(['ok', 'caution', 'unknown'])).toBe('caution');
    expect(worstLevel(['unknown', 'unknown'])).toBe('unknown');
    expect(worstLevel([])).toBe('unknown');
  });
});

describe('rules.json の形の確認', () => {
  it('壊れた rules はどこが悪いかを書いてエラーにする', () => {
    expect(() => parseRules({ version: '1', metrics: [], rules: [{ id: 'x', direction: 'up' }], references: [] })).toThrow(
      RulesFormatError,
    );
    expect(() =>
      parseRules({
        version: '1',
        metrics: [],
        references: [],
        rules: [
          {
            id: 'x',
            strokes: ['serve'],
            views: ['side'],
            category: 'injury',
            bodyRegion: 'knee',
            metric: 'm',
            direction: 'below',
            caution: 5,
            alert: 10,
            minConfidence: 0.5,
            evidence: [],
          },
        ],
      }),
    ).toThrow(/alert > caution/);
  });
});

describe('研究部の rules.json（src/analysis/rules.json）', () => {
  it('形が contracts.md 5章に合っている', () => {
    expect(defaultRules.rules.length).toBeGreaterThan(0);
  });

  it('ルールが使う指標をエンジンがすべて計算できる', () => {
    const missing = defaultRules.rules.map((r) => r.metric).filter((m) => !(m in METRIC_UNITS));
    expect(missing).toEqual([]);
  });

  it('ルールの evidence はすべて references にある', () => {
    const refs = new Set(defaultRules.references.map((r) => r.id));
    const dangling = defaultRules.rules.flatMap((r) => r.evidence.filter((e) => !refs.has(e)).map((e) => `${r.id}:${e}`));
    expect(dangling).toEqual([]);
  });

  it('本物のルールで合成サーブを最後まで解析できる', () => {
    for (const view of ['side', 'back', 'front'] as const) {
      const r = analyzeSwing(idealServe({ view }), { stroke: 'serve', hand: 'right', view }, defaultRules);
      expect(r.rulesVersion).toBe(defaultRules.version);
      expect(r.injuryRisks.length + r.efficiency.length).toBe(defaultRules.rules.filter((x) => x.strokes.includes('serve')).length);
      for (const j of [...r.injuryRisks, ...r.efficiency]) {
        if (j.level === 'unknown') expect(j.reason ?? (j.pendingVerification ? 'pending_verification' : undefined)).toBeTruthy();
      }
    }
  });
});

describe('実際の MediaPipe の出力（Playwright で pose.html を動かして得たもの）', () => {
  // 静止画（ヨガのポーズ）を横に流した動画を推定した 30 コマ。スイングではないが、実データの形で最後まで動くことを確かめる。
  it('形を受け付け、解析が最後まで通る', async () => {
    const track = (await import('./fixtures/mediapipe-pan.track.json')).default as unknown as PoseTrack;
    expect(track.frames[0].landmarks).toHaveLength(33);
    expect(track.frames[0].world).toHaveLength(33);
    const r = analyzeSwing(track, { stroke: 'forehand', hand: 'right', view: 'back' }, defaultRules);
    expect(r.confidence.score).toBeGreaterThan(0.8);
    expect(r.phases.impactFrame).toBeGreaterThanOrEqual(0);
    expect(Object.keys(r.metrics).length).toBeGreaterThanOrEqual(14);
  });
});
