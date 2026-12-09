/**
 * 解析結果を画面に出す形に整える（React Native に依存しない純粋な関数。単体テストあり）。
 * 文言はライティング部の ja.ts、判定ルールは研究部の rules.json を読むだけ。
 */
import { levelFor, OK_WITHHELD_RULE_IDS } from '../analysis/rules';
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

type LevelOf = Pick<RuleJudgement, 'level' | 'ruleId' | 'pendingVerification'>;

/**
 * 実機での確かめ待ちのルールか（ゲート3 D1）。エンジン 0.2.0 以降は判定に入っている。
 * それより前に保存・共有された結果（項目が無い）は ruleId で判断する。
 */
export function isPendingVerification(j: Pick<RuleJudgement, 'ruleId' | 'pendingVerification'>): boolean {
  return j.pendingVerification ?? OK_WITHHELD_RULE_IDS.includes(j.ruleId);
}

/** 画面で使う判定：確かめ待ちのルールは、古い結果の「問題なし」も「測れない（確認中）」として扱う */
export function effectiveLevel(j: LevelOf): Level {
  return j.level === 'ok' && isPendingVerification(j) ? 'unknown' : j.level;
}

/** 画面上の判定。信頼度「低」と、確かめ待ちのルールの要確認・注意は「参考」 */
export function displayLevel(j: LevelOf, tier: ConfidenceTier): DisplayLevel {
  const level = effectiveLevel(j);
  if ((level === 'alert' || level === 'caution') && (tier === 'low' || isPendingVerification(j))) return 'reference';
  return level;
}

export type Counts = Record<DisplayLevel, number>;

export function countLevels(list: RuleJudgement[], tier: ConfidenceTier): Counts {
  const c: Counts = { alert: 0, caution: 0, ok: 0, unknown: 0, reference: 0 };
  for (const j of list) c[displayLevel(j, tier)]++;
  return c;
}

/**
 * 「目立つ傾向は見つかりませんでした」を出してよいか（ゲート3 D3、product-spec §6.3）。
 * 信頼度が低・結果なしのとき、問題なしが1件もないとき、注意・要確認・参考が1件でもあるときは出さない。
 */
export function showAllClear(counts: Pick<Counts, 'alert' | 'caution' | 'reference' | 'ok'>, tier: ConfidenceTier): boolean {
  if (tier === 'low' || tier === 'none') return false;
  return counts.alert + counts.caution + counts.reference === 0 && counts.ok > 0;
}

/** 一覧（AnalysisMeta.counts）用の件数。確かめ待ちの注意・要確認は reference に数える（信頼度の段階は見ない） */
export function metaCounts(result: Pick<AnalysisResult, 'injuryRisks' | 'efficiency'>) {
  const c = { alert: 0, caution: 0, ok: 0, unknown: 0, reference: 0 };
  for (const j of allJudgements(result)) {
    const level = effectiveLevel(j);
    if ((level === 'alert' || level === 'caution') && isPendingVerification(j)) c.reference++;
    else c[level]++;
  }
  return c;
}

/** 共有の一覧・やりとりの札に使う件数 */
export type BadgeCounts = { alert: number; caution: number; reference: number };

/**
 * 共有の札の件数（qa D12）。サーバーが counts.reference を返すときはサーバーの件数をそのまま使う。
 * そうでない古いサーバーでは、中身（result）があれば画面と同じ数え方（metaCounts）で数え直す。
 * エンジン 0.1.0 の頃に送られた共有は、サーバーの件数（overall.counts）に確かめ待ちの腰の注意が
 * 「注意」として入ったままなので、中身を見られるときはこちらを使う。中身が無ければサーバーの件数。
 */
export function shareBadgeCounts(
  counts: { alert: number; caution: number; reference?: number },
  result?: Pick<AnalysisResult, 'injuryRisks' | 'efficiency'> | null,
  fixed?: BadgeCounts | null,
): BadgeCounts {
  // サーバーが reference を返す版は、サーバーが result から数え直している。これを最優先にする
  if (typeof counts.reference === 'number') return { alert: counts.alert ?? 0, caution: counts.caution ?? 0, reference: counts.reference };
  if (result && Array.isArray(result.injuryRisks) && Array.isArray(result.efficiency)) {
    const c = metaCounts(result);
    return { alert: c.alert, caution: c.caution, reference: c.reference };
  }
  // 一覧：一度開いた共有の数え直し（端末の share-badges）
  if (fixed) return fixed;
  return { alert: counts.alert ?? 0, caution: counts.caution ?? 0, reference: counts.reference ?? 0 };
}

/** 札の並び。信頼度「低」なら注意・要確認も「参考」にまとめる。0件の札は出さない */
export function shareBadges(c: BadgeCounts, low: boolean): { level: 'alert' | 'caution' | 'reference'; count: number }[] {
  const list: { level: 'alert' | 'caution' | 'reference'; count: number }[] = low
    ? [{ level: 'reference', count: c.alert + c.caution + c.reference }]
    : [
        { level: 'alert', count: c.alert },
        { level: 'caution', count: c.caution },
        { level: 'reference', count: c.reference },
      ];
  return list.filter((b) => b.count > 0);
}

/** 確かめ待ちのルール（サーブの腰の2ルール）が結果に入っているか（S07 の pendingNote） */
export function hasPendingVerification(result: Pick<AnalysisResult, 'injuryRisks' | 'efficiency'>): boolean {
  return allJudgements(result).some((j) => isPendingVerification(j) && !(j.level === 'unknown' && j.reason));
}

export function sumCounts(a: Counts, b: Counts): Counts {
  return {
    alert: a.alert + b.alert,
    caution: a.caution + b.caution,
    reference: a.reference + b.reference,
    ok: a.ok + b.ok,
    unknown: a.unknown + b.unknown,
  };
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
    // 確かめ待ち（参考）のルールは優先の3点に入れない（S08 の一覧には「参考」で出る）
    .filter(({ j }) => (j.level === 'alert' || j.level === 'caution') && !isPendingVerification(j))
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
    const d = displayLevel(j, tier);
    const cur = out[j.bodyRegion];
    if (cur === undefined || LEVEL_RANK[d] > LEVEL_RANK[cur]) out[j.bodyRegion] = d;
  }
  return out;
}

/** 「測れない」が半分以上か（S07 の撮り直しの案内） */
export function manyUnknown(result: AnalysisResult): boolean {
  const all = allJudgements(result);
  if (!all.length) return false;
  return all.filter((j) => effectiveLevel(j) === 'unknown').length * 2 >= all.length;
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

type JudgedValue = Pick<RuleJudgement, 'metric' | 'direction' | 'caution' | 'alert' | 'value'>;

/**
 * 判定と食い違わない表示の値（qa D9）。ふだんは metricVars と同じ桁。
 * 丸めた値を、目安の文に出る（同じく丸めた）目安と比べたときに判定が変わる場合だけ、桁を足す。
 * 例：膝の曲げ 15.4°（目安「15°以下で注意」・判定は問題なし）は「15°」でなく「15.4°」と出す。
 */
export function judgedValueVars(j: JudgedValue): { value: string; unit: string } | null {
  const base = valueVars(j.metric, j.value);
  const d = displayOf(j.metric);
  if (!base || !d || j.value == null) return base;
  const actual = levelFor(j.value, j);
  if (actual === 'unknown') return base;
  const shownRule = {
    direction: j.direction,
    caution: Number(metricVars(j.metric, j.caution).value),
    alert: Number(metricVars(j.metric, j.alert).value),
  };
  const scaled = j.value * d.scale;
  for (let extra = 0; extra <= 3; extra++) {
    const text = scaled.toFixed(d.decimals + extra);
    if (levelFor(Number(text), shownRule) === actual) return { value: text, unit: d.unit };
  }
  return { value: scaled.toFixed(d.decimals + 3), unit: d.unit };
}

/** 判定と食い違わない表示の値の文（単位つき）。値がないときは「—」 */
export function judgedValueText(j: JudgedValue): string {
  const v = judgedValueVars(j);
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
  const level = effectiveLevel(j);
  if (level === 'unknown') return unknownText(j, cond, rules);
  if (!copy) return '';
  if (level === 'ok') return copy.okText;
  const v = judgedValueVars(j);
  const text = fmt(copy.whatWeSaw, v ?? {});
  return isPendingVerification(j) ? `${text}\n${missing.pendingVerification.reference}` : text;
}

/** 測れない理由の文（理由コード → ja.ts の unknownReasonText。撮影方向は views を差し込む） */
export function unknownText(
  j: Pick<RuleJudgement, 'ruleId' | 'reason'> & Partial<Pick<RuleJudgement, 'pendingVerification'>>,
  cond: Pick<Conditions, 'view'>,
  rules: Pick<RulesFile, 'rules'>,
): string {
  // 目安内だが確かめ待ちで「問題なし」を出さないとき（理由コードは付かない）
  if (!j.reason && isPendingVerification(j)) return missing.pendingVerification.text;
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

/**
 * ジュニアか（保護者の子ども、またはコーチが選んだジュニア会員。ログインなしは年齢が分からないので出す側に倒す）。
 * isMinor：ログインした本人が18歳未満（/me の user.minor）。本人の解析（self）でもジュニアとして扱う（qa D10）。
 */
export function isJuniorSubject(subject: Subject | undefined, role: 'guest' | 'member' | 'staff', isMinor = false): boolean {
  if (isMinor && role === 'member' && (!subject || subject.kind === 'self')) return true;
  if (!subject) return role === 'guest';
  if (subject.kind === 'child') return true;
  if (subject.kind === 'member') return subject.junior !== false;
  if (subject.kind === 'none') return true;
  return role === 'guest';
}
