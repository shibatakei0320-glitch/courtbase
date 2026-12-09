/**
 * rules.json（contracts.md 5章）の読み込みと判定。
 */
import type {
  Conditions,
  Level,
  MetricValue,
  Rule,
  RuleJudgement,
  RulesFile,
} from './types';

export class RulesFormatError extends Error {}

const STROKES = ['serve', 'forehand', 'backhand_one', 'backhand_two'];
const VIEWS = ['side', 'back', 'front'];
const CATEGORIES = ['injury', 'efficiency'];
const REGIONS = ['shoulder', 'elbow', 'wrist', 'lower_back', 'knee', 'hip', 'whole_chain'];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 形を確かめて RulesFile として返す。おかしなところがあれば RulesFormatError（どのルールのどの項目かを書く）。 */
export function parseRules(json: unknown): RulesFile {
  if (!isObj(json)) throw new RulesFormatError('rules.json: トップレベルがオブジェクトではありません');
  const errors: string[] = [];
  if (typeof json.version !== 'string') errors.push('version が文字列ではありません');
  if (!Array.isArray(json.metrics)) errors.push('metrics が配列ではありません');
  if (!Array.isArray(json.rules)) errors.push('rules が配列ではありません');
  if (!Array.isArray(json.references)) errors.push('references が配列ではありません');
  if (errors.length) throw new RulesFormatError(`rules.json: ${errors.join(' / ')}`);

  const ids = new Set<string>();
  (json.rules as unknown[]).forEach((r, i) => {
    const at = isObj(r) && typeof r.id === 'string' ? r.id : `rules[${i}]`;
    if (!isObj(r)) return errors.push(`${at}: オブジェクトではありません`);
    if (typeof r.id !== 'string') errors.push(`${at}: id`);
    else if (ids.has(r.id)) errors.push(`${at}: id が重複しています`);
    else ids.add(r.id);
    if (!Array.isArray(r.strokes) || !r.strokes.every((s) => STROKES.includes(s as string))) errors.push(`${at}: strokes`);
    if (!Array.isArray(r.views) || !r.views.every((s) => VIEWS.includes(s as string))) errors.push(`${at}: views`);
    if (!CATEGORIES.includes(r.category as string)) errors.push(`${at}: category`);
    if (!REGIONS.includes(r.bodyRegion as string)) errors.push(`${at}: bodyRegion`);
    if (typeof r.metric !== 'string') errors.push(`${at}: metric`);
    if (r.direction !== 'below' && r.direction !== 'above') errors.push(`${at}: direction`);
    if (typeof r.caution !== 'number' || typeof r.alert !== 'number') errors.push(`${at}: caution / alert`);
    else if (r.direction === 'below' && r.alert > r.caution) errors.push(`${at}: below なのに alert > caution`);
    else if (r.direction === 'above' && r.alert < r.caution) errors.push(`${at}: above なのに alert < caution`);
    if (typeof r.minConfidence !== 'number') errors.push(`${at}: minConfidence`);
    if (!Array.isArray(r.evidence)) errors.push(`${at}: evidence`);
    if (r.okSuppressed !== undefined && typeof r.okSuppressed !== 'boolean' && !isObj(r.okSuppressed)) {
      errors.push(`${at}: okSuppressed`);
    }
  });
  if (errors.length) throw new RulesFormatError(`rules.json: ${errors.join(' / ')}`);
  return json as unknown as RulesFile;
}

/** 配列の指標を1つの値にする（省略時は悪い側: below → 最小、above → 最大） */
export function aggregateValue(value: number | number[], rule: Pick<Rule, 'direction' | 'aggregate' | 'index'>): number {
  if (!Array.isArray(value)) return value;
  const v = value.filter(Number.isFinite);
  if (rule.index != null) return value[rule.index] ?? NaN;
  if (!v.length) return NaN;
  const agg = rule.aggregate ?? (rule.direction === 'below' ? 'min' : 'max');
  if (agg === 'min') return Math.min(...v);
  if (agg === 'max') return Math.max(...v);
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/** しきい値との比較（境界ちょうどは重い側に入れる） */
export function levelFor(value: number, rule: Pick<Rule, 'direction' | 'caution' | 'alert'>): Level {
  if (!Number.isFinite(value)) return 'unknown';
  if (rule.direction === 'below') {
    if (value <= rule.alert) return 'alert';
    if (value <= rule.caution) return 'caution';
    return 'ok';
  }
  if (value >= rule.alert) return 'alert';
  if (value >= rule.caution) return 'caution';
  return 'ok';
}

/**
 * 実機での確かめが終わるまで「問題なし」を出さないルール（ゲート3 D1・CEO 決定）。
 * サーブの腰の2ルールは MediaPipe のワールド座標の軸がカメラに沿う（重力に沿わない）とみられ、
 * スマホの傾きの分だけ角度がずれる（10° の傾きで「注意」が「問題なし」に変わる合成例あり）。
 * rules.json に okSuppressed があればそれに従い、無ければこの一覧で判断する。
 */
export const OK_WITHHELD_RULE_IDS: readonly string[] = ['serve_trunk_extension', 'serve_trunk_lateral_tilt'];

/** このルールで「問題なし」を出さないか（rules.json の okSuppressed が優先、無ければ ruleId） */
export function isOkWithheld(rule: Pick<Rule, 'id' | 'okSuppressed'>): boolean {
  if (rule.okSuppressed !== undefined && rule.okSuppressed !== null) return rule.okSuppressed !== false;
  return OK_WITHHELD_RULE_IDS.includes(rule.id);
}

export function judgeRule(
  rule: Rule,
  metrics: Record<string, MetricValue>,
  cond: Conditions,
  globalSuppressed: boolean,
): RuleJudgement {
  const m = metrics[rule.metric];
  const base: RuleJudgement = {
    ruleId: rule.id,
    category: rule.category,
    bodyRegion: rule.bodyRegion,
    metric: rule.metric,
    level: 'unknown',
    value: null,
    unit: m?.unit,
    direction: rule.direction,
    caution: rule.caution,
    alert: rule.alert,
    confidence: m?.confidence ?? 0,
    minConfidence: rule.minConfidence,
    frame: m?.frame,
    t: m?.t,
    evidence: rule.evidence ?? [],
    literatureFinding: rule.literatureFinding ?? '',
    appThresholdRationale: rule.appThresholdRationale ?? '',
    coachingCue: rule.coachingCue ?? '',
    pendingVerification: isOkWithheld(rule),
  };
  // 判定停止中のルールは、撮影方向の問題ではないので view_not_supported にしない
  if (rule.suspended) return { ...base, reason: 'not_implemented' };
  if (!rule.views.includes(cond.view)) return { ...base, reason: 'view_not_supported' };
  if (!m) return { ...base, reason: 'not_implemented' };
  if (m.status !== 'measured' || m.value == null) return { ...base, reason: m.reason ?? 'missing_landmarks' };
  const value = aggregateValue(m.value, rule);
  const rounded = Number.isFinite(value) ? value : null;
  if (globalSuppressed) return { ...base, value: rounded, reason: 'global_low_confidence' };
  if (m.confidence < rule.minConfidence) return { ...base, value: rounded, reason: 'low_confidence' };
  const level = levelFor(value, rule);
  // 確かめ待ちのルールは、目安内でも「問題なし」と言わない（測れない＝確認中）。目安超えはそのまま返し、画面で「参考」にする
  if (level === 'ok' && base.pendingVerification) return { ...base, value: rounded, level: 'unknown' };
  return { ...base, value: rounded, level };
}

export const LEVEL_SEVERITY: Record<Level, number> = { alert: 3, caution: 2, ok: 1, unknown: 0 };

/** 一番重い判定（すべて unknown なら unknown） */
export function worstLevel(levels: Level[]): Level {
  let worst: Level = 'unknown';
  for (const l of levels) if (LEVEL_SEVERITY[l] > LEVEL_SEVERITY[worst]) worst = l;
  return worst;
}

export function sortJudgements(list: RuleJudgement[]): RuleJudgement[] {
  return list
    .map((j, i) => ({ j, i }))
    .sort((a, b) => LEVEL_SEVERITY[b.j.level] - LEVEL_SEVERITY[a.j.level] || a.i - b.i)
    .map(({ j }) => j);
}
