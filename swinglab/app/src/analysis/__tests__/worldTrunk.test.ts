/**
 * rules.json 1.1.0 の提案指標 trunk_extension_world_max / trunk_lateral_tilt_world_max と、
 * suspended のルールを not_implemented（判定停止中）にする扱いのテスト（合成データ）。
 */
import { describe, expect, it } from 'vitest';

import { defaultRules } from '../defaultRules';
import { analyzeSwing } from '../engine';
import { worldTrunkAngles } from '../metrics';
import { isOkWithheld, judgeRule, parseRules } from '../rules';
import type { Conditions, MetricValue, Rule, View } from '../types';
import rulesFixture from './fixtures/rules.fixture.json';
import { idealServe, TROPHY_T } from './fixtures/synth';

const rules = parseRules(rulesFixture);
const serve = (view: View, hand: 'right' | 'left' = 'right'): Conditions => ({ stroke: 'serve', hand, view });
const num = (m: MetricValue) => {
  expect(m.status).toBe('measured');
  return m.value as number;
};

describe('trunk_extension_world_max（体の向き基準の反り）', () => {
  it.each(['side', 'back', 'front'] as const)('%s から撮っても、合成の反り20°を ±2° で読む（2D版は真横で縮む）', (view) => {
    const r = analyzeSwing(idealServe({ view }, { trunkExtensionMax: 20, trunkLateralTiltMax: 0 }), serve(view), rules);
    const m = r.metrics.trunk_extension_world_max;
    expect(num(m)).toBeGreaterThan(18);
    expect(num(m)).toBeLessThan(22);
    expect(m.source).toBe('world');
    expect(m.unit).toBe('deg');
    // 最大はトロフィー付近（loading の終わり）で出る
    expect(Math.abs((m.frame ?? 0) / 60 - TROPHY_T)).toBeLessThan(0.1);
    expect(m.details?.atTrophy).toBeCloseTo(20, 0);
    expect(typeof m.details?.atImpact).toBe('number');
    if (view === 'side') expect(num(r.metrics.trunk_extension_max)).toBeLessThan(15);
  });

  it('反りが大きいほど値も大きい（35° > 20° > 5°）', () => {
    const v = [5, 20, 35].map((e) =>
      num(analyzeSwing(idealServe({ view: 'back' }, { trunkExtensionMax: e, trunkLateralTiltMax: 10 }), serve('back'), rules).metrics.trunk_extension_world_max),
    );
    expect(v[0]).toBeLessThan(v[1]);
    expect(v[1]).toBeLessThan(v[2]);
    expect(Math.abs(v[2] - 35)).toBeLessThan(2);
  });

  it('左利きでも同じ値（左右反転）', () => {
    const a = num(analyzeSwing(idealServe({ view: 'side' }, { trunkExtensionMax: 25 }), serve('side'), rules).metrics.trunk_extension_world_max);
    const b = num(
      analyzeSwing(idealServe({ view: 'side', hand: 'left' }, { trunkExtensionMax: 25 }), serve('side', 'left'), rules).metrics.trunk_extension_world_max,
    );
    expect(Math.abs(a - b)).toBeLessThan(0.5);
  });

  it('ワールド座標がないときは no_world_landmarks', () => {
    const r = analyzeSwing(idealServe({ view: 'side', noWorld: true }), serve('side'), rules);
    expect(r.metrics.trunk_extension_world_max.status).toBe('unknown');
    expect(r.metrics.trunk_extension_world_max.reason).toBe('no_world_landmarks');
    expect(r.metrics.trunk_lateral_tilt_world_max.reason).toBe('no_world_landmarks');
  });

  it('ノイズがあっても大きくはずれない', () => {
    const r = analyzeSwing(idealServe({ view: 'back', noiseWorld: 0.005, noisePx: 2, seed: 7 }, { trunkExtensionMax: 20, trunkLateralTiltMax: 0 }), serve('back'), rules);
    expect(Math.abs(num(r.metrics.trunk_extension_world_max) - 20)).toBeLessThan(5);
  });
});

describe('trunk_lateral_tilt_world_max（体の向き基準の横への傾き）', () => {
  it.each(['side', 'back', 'front'] as const)('%s：合成の横傾き25°を ±2° で読み、非利き手側と記録する', (view) => {
    const r = analyzeSwing(idealServe({ view }, { trunkExtensionMax: 0, trunkLateralTiltMax: 25 }), serve(view), rules);
    const m = r.metrics.trunk_lateral_tilt_world_max;
    expect(Math.abs(num(m) - 25)).toBeLessThan(2);
    // 合成データの正の横傾き＝利き手の反対側へ倒れる
    expect(m.details?.side).toBe('non_dominant');
    expect(m.details?.signed as number).toBeLessThan(0);
  });

  it('左利きは符号が逆（右肩の側へ倒れる＝左利きの非利き手側）', () => {
    const r = analyzeSwing(idealServe({ view: 'back', hand: 'left' }, { trunkExtensionMax: 0, trunkLateralTiltMax: 25 }), serve('back', 'left'), rules);
    const m = r.metrics.trunk_lateral_tilt_world_max;
    expect(m.details?.side).toBe('non_dominant');
    expect(m.details?.signed as number).toBeGreaterThan(0);
  });

  it('反りと横傾きを取り違えない（反りだけなら横傾きはほぼ0）', () => {
    const r = analyzeSwing(idealServe({ view: 'back' }, { trunkExtensionMax: 30, trunkLateralTiltMax: 0 }), serve('back'), rules);
    expect(num(r.metrics.trunk_lateral_tilt_world_max)).toBeLessThan(3);
  });

  it('既存の details.worldLateralTiltMax（真後ろ・正面）と同じ定義', () => {
    const r = analyzeSwing(idealServe({ view: 'back' }, { trunkExtensionMax: 10, trunkLateralTiltMax: 20 }), serve('back'), rules);
    expect(num(r.metrics.trunk_lateral_tilt_world_max)).toBeCloseTo(r.metrics.trunk_lateral_tilt_max.details?.worldLateralTiltMax as number, 0);
  });
});

describe('worldTrunkAngles の除外条件', () => {
  const frame = (shoulderL: [number, number, number], shoulderR: [number, number, number]) => {
    const w = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
    w[11] = { x: shoulderL[0], y: shoulderL[1], z: shoulderL[2] };
    w[12] = { x: shoulderR[0], y: shoulderR[1], z: shoulderR[2] };
    w[23] = { x: -0.1, y: 0, z: 0 };
    w[24] = { x: 0.1, y: 0, z: 0 };
    return w;
  };
  const prep = (frames: ReturnType<typeof frame>[], missing: boolean[] = frames.map(() => false)) => ({
    n: frames.length,
    worldAvailable: true,
    world: frames,
    detected: frames.map(() => true),
    missing: frames.map((_, i) => Array.from({ length: 33 }, (_, k) => missing[i] && k === 11)),
  });

  it('まっすぐ立った姿勢は反り0・傾き0', () => {
    const a = worldTrunkAngles(prep([frame([-0.2, -0.5, 0], [0.2, -0.5, 0])]), 0, 0)!;
    expect(a.ext[0]).toBeCloseTo(0, 5);
    expect(a.lat[0]).toBeCloseTo(0, 5);
  });

  it('肩の線がほぼ縦（水平成分が肩幅の30%未満）のコマは除く', () => {
    const a = worldTrunkAngles(prep([frame([0, -0.2, 0], [0.05, -0.6, 0])]), 0, 0)!;
    expect(Number.isNaN(a.ext[0])).toBe(true);
    expect(Number.isNaN(a.lat[0])).toBe(true);
  });

  it('肩・腰が欠けたコマは除く', () => {
    const f = frame([-0.2, -0.5, 0], [0.2, -0.5, 0]);
    const a = worldTrunkAngles(prep([f, f], [true, false]), 0, 1)!;
    expect(Number.isNaN(a.ext[0])).toBe(true);
    expect(Number.isFinite(a.ext[1])).toBe(true);
  });

  it('ワールド座標がなければ null', () => {
    expect(worldTrunkAngles({ n: 1, worldAvailable: false, world: null, detected: [true], missing: [[]] }, 0, 0)).toBeNull();
  });
});

describe('suspended のルールは not_implemented（判定停止中）', () => {
  it('rules.json 1.1.0 の serve_trunk_extension / serve_trunk_lateral_tilt は、どの撮影方向でも not_implemented', () => {
    for (const view of ['side', 'back', 'front'] as const) {
      const r = analyzeSwing(idealServe({ view }), serve(view), defaultRules);
      for (const id of ['serve_trunk_extension', 'serve_trunk_lateral_tilt']) {
        const rule = defaultRules.rules.find((x) => x.id === id);
        if (!rule?.suspended) continue; // 研究部が再開したら対象外
        const j = [...r.injuryRisks, ...r.efficiency].find((x) => x.ruleId === id);
        expect(j?.level).toBe('unknown');
        expect(j?.reason).toBe('not_implemented');
      }
    }
  });

  it('views に入っていても suspended が優先。suspended がなければ従来どおり', () => {
    const base = rules.rules[0];
    const r = analyzeSwing(idealServe(), serve('side'), rules);
    const susp: Rule = { ...base, suspended: { reason: 'test' } };
    expect(judgeRule(susp, r.metrics, serve('side'), false).reason).toBe('not_implemented');
    const noView: Rule = { ...base, views: [] };
    expect(judgeRule(noView, r.metrics, serve('side'), false).reason).toBe('view_not_supported');
  });
});

describe('ゲート3 D1：サーブの腰の2ルールは「問題なし」を出さない（スマホの傾き）', () => {
  const WAIST = ['serve_trunk_extension', 'serve_trunk_lateral_tilt'];
  const find = (r: ReturnType<typeof analyzeSwing>, id: string) => [...r.injuryRisks, ...r.efficiency].find((x) => x.ruleId === id)!;
  const tilts: { roll?: number; pitch?: number }[] = [
    {},
    { roll: 5 },
    { roll: -5 },
    { roll: 10 },
    { roll: -10 },
    { pitch: 5 },
    { pitch: -5 },
    { pitch: 10 },
    { pitch: -10 },
  ];

  it('合成テストの傾きが効いている：真横で pitch +10° だと、真の反り30°・横傾き40°（注意）が目安内まで小さく読まれる', () => {
    const r = analyzeSwing(
      idealServe({ view: 'side', cameraPitch: 10 }, { trunkExtensionMax: 30, trunkLateralTiltMax: 40 }),
      serve('side'),
      defaultRules,
    );
    const ext = num(r.metrics.trunk_extension_world_max);
    const lat = num(r.metrics.trunk_lateral_tilt_world_max);
    expect(ext).toBeLessThan(25);
    expect(lat).toBeLessThan(35);
    // 値は目安内だが、判定は「問題なし」ではなく 測れない（確認中）
    for (const id of WAIST) {
      const j = find(r, id);
      expect(j.level).toBe('unknown');
      expect(j.pendingVerification).toBe(true);
      expect(j.reason).toBeUndefined();
      expect(j.value).not.toBeNull();
    }
  });

  for (const view of ['side', 'back', 'front'] as const) {
    it.each(tilts)(`${view}：傾き %o でも、真の反り30°・横傾き40°が「問題なし」にならない`, ({ roll, pitch }) => {
      const r = analyzeSwing(
        idealServe({ view, cameraRoll: roll, cameraPitch: pitch }, { trunkExtensionMax: 30, trunkLateralTiltMax: 40 }),
        serve(view),
        defaultRules,
      );
      for (const id of WAIST) {
        const j = find(r, id);
        expect(j.level).not.toBe('ok');
        expect(j.pendingVerification).toBe(true);
      }
    });
  }

  it('まっすぐ立ったサーブ（反り・横傾き 0°）でも、傾き 0°/5°/10° のどれでも「問題なし」にならない', () => {
    for (const t of tilts) {
      const r = analyzeSwing(
        idealServe({ view: 'back', cameraRoll: t.roll, cameraPitch: t.pitch }, { trunkExtensionMax: 0, trunkLateralTiltMax: 0 }),
        serve('back'),
        defaultRules,
      );
      for (const id of WAIST) expect(find(r, id).level).toBe('unknown');
    }
  });

  it('目安を超えたときは注意・要確認を出す（画面で「参考」にするため pendingVerification を付ける）', () => {
    const r = analyzeSwing(idealServe({ view: 'back' }, { trunkExtensionMax: 40, trunkLateralTiltMax: 50 }), serve('back'), defaultRules);
    for (const id of WAIST) {
      const j = find(r, id);
      expect(j.level).toBe('alert');
      expect(j.pendingVerification).toBe(true);
    }
    // 参考のルールは、コマ送りの印の色（注意・要確認）にしない
    for (const k of r.keyFrames) {
      if (k.ruleIds.length && k.ruleIds.every((id) => WAIST.includes(id))) expect(k.level).toBe('unknown');
    }
  });

  it('ほかのルールは従来どおり「問題なし」を出し、pendingVerification は false', () => {
    const r = analyzeSwing(idealServe({ view: 'side' }), serve('side'), defaultRules);
    const others = [...r.injuryRisks, ...r.efficiency].filter((j) => !WAIST.includes(j.ruleId));
    expect(others.some((j) => j.level === 'ok')).toBe(true);
    for (const j of others) expect(j.pendingVerification).toBe(false);
  });

  it('rules.json の okSuppressed があればそれに従う（false で解除、true でほかのルールにも効く）。無ければ ruleId', () => {
    const r = analyzeSwing(idealServe({ view: 'back' }, { trunkExtensionMax: 0, trunkLateralTiltMax: 0 }), serve('back'), defaultRules);
    const ext = defaultRules.rules.find((x) => x.id === 'serve_trunk_extension')!;
    const plain: Rule = { ...ext, suspended: undefined };
    delete (plain as Record<string, unknown>).okSuppressed;
    expect(isOkWithheld(plain)).toBe(true);
    expect(judgeRule(plain, r.metrics, serve('back'), false).level).toBe('unknown');
    const released: Rule = { ...plain, okSuppressed: false };
    expect(isOkWithheld(released)).toBe(false);
    expect(judgeRule(released, r.metrics, serve('back'), false).level).toBe('ok');
    const other: Rule = { ...plain, id: 'some_other_rule', okSuppressed: { reason: 'test' } };
    expect(judgeRule(other, r.metrics, serve('back'), false).level).toBe('unknown');
    const otherPlain: Rule = { ...plain, id: 'some_other_rule' };
    expect(judgeRule(otherPlain, r.metrics, serve('back'), false).level).toBe('ok');
  });

  it('okSuppressed の形がおかしい rules.json は読み込みで止める', () => {
    const bad = JSON.parse(JSON.stringify(rulesFixture));
    bad.rules[0].okSuppressed = 'yes';
    expect(() => parseRules(bad)).toThrow(/okSuppressed/);
  });
});
