/**
 * 解析結果を画面に出す形に整える（React Native に依存しない純粋な関数。単体テストあり）。
 * 文言はライティング部の ja.ts、判定ルールは研究部の rules.json を読むだけ。
 */
import type {
  AnalysisResult,
  BodyRegion,
  Conditions,
  Level,
  Reference,
  Rule,
  RuleCategory,
  RuleJudgement,
  RulesFile,
  Stroke,
  View,
} from '../analysis/types';
import {
  evidence as evidenceCopy,
  fmt,
  guide as guideCopy,
  metricDisplay,
  rules as ruleCopy,
  unknownReason,
  unknownReasonText,
  viewShortLabel,
  type UnknownReasonCode,
} from '../copy/ja';
import { missing } from '../copy/missing';
import type { Subject } from '../storage/types';

/** 画面上の判定。信頼度「低」の要確認・注意は「参考」に弱める（product-spec §6.1） */
export type DisplayLevel = Level | 'reference';
export type ConfidenceTier = 'high' | 'medium' | 'low' | 'none';

export function confidenceTier(result: Pick<AnalysisResult, 'confidence'>): ConfidenceTier {
  if (result.confidence.suppressed) return 'none';
  return result.confidence.level;
}

export function displayLevel(level: Level, tier: ConfidenceTier): DisplayLevel {
  if (tier === 'low' && (level === 'alert' || level === 'caution')) return 'reference';
  return level;
}

export type Counts = Record<DisplayLevel, number>;

export function countLevels(list: RuleJudgement[], tier: ConfidenceTier): Counts {
  const c: Counts = { alert: 0, caution: 0, ok: 0, unknown: 0, reference: 0 };
  for (const j of list) c[displayLevel(j.level, tier)]++;
  return c;
}

export function categoryCounts(result: AnalysisResult): Record<RuleCategory, Counts> {
  const tier = confidenceTier(result);
  return { injury: countLevels(result.injuryRisks, tier), efficiency: countLevels(result.efficiency, tier) };
}

export function allJudgements(result: Pick<AnalysisResult, 'injuryRisks' | 'efficiency'>): RuleJudgement[] {
  return [...result.injuryRisks, ...result.efficiency];
}

/**
 * 優先して見てほしい点（最大 max 件）。要確認 → 注意、同じなら怪我の区分を先に。
 * 同じ指標を使うルール（例：膝の曲げの肩・肘）は1つにまとめる（copy.md 4.5）。
 * 信頼度「低」「結果なし」のときは出さない（product-spec §6.1）。
 */
export function priorityItems(result: AnalysisResult, max = 3): RuleJudgement[] {
  const tier = confidenceTier(result);
  if (tier === 'low' || tier === 'none') return [];
  const flagged = allJudgements(result)
    .map((j, i) => ({ j, i }))
    .filter(({ j }) => j.level === 'alert' || j.level === 'caution')
    .sort(
      (a, b) =>
        (a.j.level === 'alert' ? 0 : 1) - (b.j.level === 'alert' ? 0 : 1) ||
        (a.j.category === 'injury' ? 0 : 1) - (b.j.category === 'injury' ? 0 : 1) ||
        a.i - b.i,
    );
  const out: RuleJudgement[] = [];
  const seenMetric = new Set<string>();
  for (const { j } of flagged) {
    if (seenMetric.has(j.metric)) continue;
    seenMetric.add(j.metric);
    out.push(j);
    if (out.length >= max) break;
  }
  return out;
}

const LEVEL_RANK: Record<DisplayLevel, number> = { alert: 4, caution: 3, reference: 2, ok: 1, unknown: 0 };

/** 部位マップ用：部位ごとの一番重い判定（whole_chain は除く。ルールが無い部位は出さない） */
export function regionLevels(list: RuleJudgement[], tier: ConfidenceTier): Partial<Record<BodyRegion, DisplayLevel>> {
  const out: Partial<Record<BodyRegion, DisplayLevel>> = {};
  for (const j of list) {
    if (j.bodyRegion === 'whole_chain') continue;
    const d = displayLevel(j.level, tier);
    const cur = out[j.bodyRegion];
    if (cur === undefined || LEVEL_RANK[d] > LEVEL_RANK[cur]) out[j.bodyRegion] = d;
  }
  return out;
}

/** 「測れない」が半分以上か（S07 の撮り直しの案内） */
export function manyUnknown(result: AnalysisResult): boolean {
  const all = allJudgements(result);
  if (!all.length) return false;
  return all.filter((j) => j.level === 'unknown').length * 2 >= all.length;
}

// ───────── 文言 ─────────

export function ruleTitle(ruleId: string): string {
  return ruleCopy[ruleId]?.title ?? ruleId;
}

/** 指標の表示の仕方（ja.ts → 無ければ missing.ts の仮置き） */
export function displayOf(metric: string) {
  return metricDisplay[metric] ?? missing.metricDisplay[metric];
}

/** ja.ts の metricVars と同じ整え方（仮置きの指標にも対応） */
export function metricVars(metric: string, value: number): { value: string; unit: string } {
  const d = displayOf(metric);
  if (!d) return { value: String(value), unit: '' };
  return { value: (value * d.scale).toFixed(d.decimals), unit: d.unit };
}

/** 表示用の値（metricVars と同じ整え方）。値がないときは null */
export function valueVars(metric: string, value: number | null | undefined): { value: string; unit: string } | null {
  if (value == null || !Number.isFinite(value)) return null;
  return metricVars(metric, value);
}

export function valueText(metric: string, value: number | null | undefined): string {
  const v = valueVars(metric, value);
  return v ? `${v.value}${v.unit}` : '—';
}

/** 「アプリの目安」の文（guide.below / guide.above に、metricVars と同じ整え方の値を入れる） */
export function guideText(j: Pick<RuleJudgement, 'metric' | 'direction' | 'caution' | 'alert'>): string {
  const c = metricVars(j.metric, j.caution);
  const a = metricVars(j.metric, j.alert);
  return fmt(j.direction === 'below' ? guideCopy.below : guideCopy.above, {
    caution: c.value,
    alert: a.value,
    unit: c.unit,
  });
}

/** 「何が見えたか」：注意・要確認は whatWeSaw、問題なしは okText、測れないは理由 */
export function judgementText(j: RuleJudgement, cond: Conditions, rules: RulesFile): string {
  const copy = ruleCopy[j.ruleId];
  if (j.level === 'unknown') return unknownText(j, cond, rules);
  if (!copy) return '';
  if (j.level === 'ok') return copy.okText;
  const v = valueVars(j.metric, j.value);
  return fmt(copy.whatWeSaw, v ?? {});
}

/** 測れない理由の文（理由コード → ja.ts の unknownReasonText。撮影方向は views を差し込む） */
export function unknownText(
  j: Pick<RuleJudgement, 'ruleId' | 'reason'>,
  cond: Pick<Conditions, 'view'>,
  rules: Pick<RulesFile, 'rules'>,
): string {
  const reason = (j.reason ?? 'missing_landmarks') as UnknownReasonCode;
  if (reason === 'not_implemented' && rules.rules.find((r) => r.id === j.ruleId)?.suspended) return missing.suspended;
  if (reason === 'view_not_supported') {
    const rule = rules.rules.find((r) => r.id === j.ruleId);
    const views = (rule?.views ?? []).map((v) => viewShortLabel[v]).join(unknownReason.viewsJoiner);
    return fmt(unknownReasonText.view_not_supported, { views, current: viewShortLabel[cond.view] });
  }
  return unknownReasonText[reason] ?? unknownReasonText.missing_landmarks;
}

/** ジュニアの腰のルールなら juniorNote を返す（必ず出す） */
export function juniorNoteFor(ruleId: string, isJunior: boolean): string | null {
  if (!isJunior) return null;
  return ruleCopy[ruleId]?.juniorNote ?? null;
}

/** 目安の近く（目安の ±10%）か（product-spec §6.3。判定は変えず、文を添えるだけ） */
export function nearThreshold(j: Pick<RuleJudgement, 'value' | 'caution' | 'alert'>): boolean {
  if (j.value == null) return false;
  return [j.caution, j.alert].some((th) => Math.abs(j.value! - th) <= Math.abs(th) * 0.1);
}

// ───────── 値のメーター ─────────

export type MeterZone = { from: number; to: number; level: 'ok' | 'caution' | 'alert' };
export type MeterModel = {
  min: number;
  max: number;
  zones: MeterZone[];
  /** 表示スケールの値（metricDisplay.scale を掛けたもの） */
  value: number | null;
  ticks: number[];
};

/** メーターの区間。表示の単位（％など）にそろえる。 */
export function meterModel(j: Pick<RuleJudgement, 'metric' | 'direction' | 'caution' | 'alert' | 'value'>): MeterModel {
  const scale = displayOf(j.metric)?.scale ?? 1;
  const c = j.caution * scale;
  const a = j.alert * scale;
  const v = j.value == null ? null : j.value * scale;
  let min = 0;
  let max: number;
  let zones: MeterZone[];
  if (j.direction === 'below') {
    max = Math.max(c * 2, a * 3, v != null ? v * 1.1 : 0);
    min = Math.min(0, v != null ? v * 1.1 : 0, a - (c - a));
    zones = [
      { from: min, to: a, level: 'alert' },
      { from: a, to: c, level: 'caution' },
      { from: c, to: max, level: 'ok' },
    ];
  } else {
    max = Math.max(a + (a - c) * 1.5, v != null ? v * 1.1 : 0);
    min = Math.min(0, v != null ? v * 1.1 : 0);
    zones = [
      { from: min, to: c, level: 'ok' },
      { from: c, to: a, level: 'caution' },
      { from: a, to: max, level: 'alert' },
    ];
  }
  if (max <= min) max = min + 1;
  return { min, max, zones, value: v, ticks: [min, ...(j.direction === 'below' ? [a, c] : [c, a]), max].map(round2) };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** 値 → 0〜1 の位置 */
export function meterPos(m: Pick<MeterModel, 'min' | 'max'>, x: number): number {
  return Math.min(1, Math.max(0, (x - m.min) / (m.max - m.min)));
}

// ───────── 撮影方向と測れる項目（rules.json の views から自動で作る） ─────────

export function rulesFor(rules: Pick<RulesFile, 'rules'>, stroke: Stroke): Rule[] {
  return rules.rules.filter((r) => r.strokes.includes(stroke));
}

export function viewCoverage(rules: Pick<RulesFile, 'rules'>, stroke: Stroke, view: View) {
  const list = rulesFor(rules, stroke);
  return {
    measurable: list.filter((r) => r.views.includes(view)),
    unmeasurable: list.filter((r) => !r.views.includes(view)),
  };
}

/** 項目名（同じ指標の重複を除いた見出し）。S03・S05 の「分かること・分からないこと」 */
export function coverageItems(list: Rule[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of list) {
    const label = displayOf(r.metric)?.label ?? r.metric;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out;
}

// ───────── 根拠（コーチだけ） ─────────

/** 文献1件の表記（ない項目は記号ごと省く）。verified のものだけ渡すこと */
export function referenceLine(r: Reference): string {
  let s = `${r.authors}（${r.year}）. ${r.title}. ${r.journal}`;
  if (r.volume) s += ` ${r.volume}`;
  if (r.issue) s += `(${r.issue})`;
  if (r.pages) s += `:${r.pages}`;
  return `${s}.`;
}

export function referenceIds(r: Reference): string[] {
  const out: string[] = [];
  if (r.doi) out.push(fmt(evidenceCopy.doi, { doi: r.doi }));
  if (typeof r.pmid === 'string' || typeof r.pmid === 'number') out.push(fmt(evidenceCopy.pmid, { pmid: r.pmid }));
  if (typeof r.pmcid === 'string') out.push(fmt(evidenceCopy.pmcid, { pmcid: r.pmcid }));
  return out;
}

/** ルールに結びついた、実在確認済みの文献だけ */
export function verifiedReferences(rules: Pick<RulesFile, 'references'>, ids: string[]): Reference[] {
  return ids
    .map((id) => rules.references.find((r) => r.id === id))
    .filter((r): r is Reference => !!r && r.verified === true);
}

/** ジュニアか（保護者の子ども、またはコーチが選んだジュニア会員。ログインなしは年齢が分からないので出す側に倒す） */
export function isJuniorSubject(subject: Subject | undefined, role: 'guest' | 'member' | 'staff'): boolean {
  if (!subject) return role === 'guest';
  if (subject.kind === 'child') return true;
  if (subject.kind === 'member') return subject.junior !== false;
  if (subject.kind === 'none') return true;
  return role === 'guest';
}
