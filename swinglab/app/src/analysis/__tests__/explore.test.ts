import { test } from 'vitest';
import { analyzeSwing } from '../engine';
import { defaultRules } from '../defaultRules';
import { idealServe, armOnlyServe, stiffKneeServe, backhandOne } from './fixtures/synth';

const show = (name: string, r: ReturnType<typeof analyzeSwing>) => {
  const m = Object.fromEntries(Object.entries(r.metrics).map(([k, v]) => [k, v.status === 'measured' ? `${JSON.stringify(v.value)} c=${v.confidence} f=${v.frame}` : `? ${v.reason}`]));
  console.log(name, JSON.stringify({ impact: r.phases.impactFrame, impT: r.phases.impactFrame / 60, load: r.phases.loadingEndFrame, loadStart: r.phases.loadingStartFrame, seg: r.chain.segments.map(s => [s.id, s.peakT?.toFixed(3), s.peakSpeed?.toFixed(0)]), m, overall: r.overall, inj: r.injuryRisks.map(j => [j.ruleId, j.level, j.value, j.reason]), eff: r.efficiency.map(j => [j.ruleId, j.level, j.value, j.reason]) }, null, 1));
};
test('explore', () => {
  show('ideal side', analyzeSwing(idealServe(), { stroke: 'serve', hand: 'right', view: 'side' }, defaultRules));
  show('arm side', analyzeSwing(armOnlyServe(), { stroke: 'serve', hand: 'right', view: 'side' }, defaultRules));
  show('stiff side', analyzeSwing(stiffKneeServe(), { stroke: 'serve', hand: 'right', view: 'side' }, defaultRules));
  show('ideal back', analyzeSwing(idealServe({ view: 'back' }), { stroke: 'serve', hand: 'right', view: 'back' }, defaultRules));
  show('bh good', analyzeSwing(backhandOne(), { stroke: 'backhand_one', hand: 'right', view: 'side' }, defaultRules));
  show('bh elbow', analyzeSwing(backhandOne({}, { elbowFlexAtImpact: 50 }), { stroke: 'backhand_one', hand: 'right', view: 'side' }, defaultRules));
});
