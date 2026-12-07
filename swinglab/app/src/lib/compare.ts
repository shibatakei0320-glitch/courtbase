/**
 * S12 過去との比較・S02 一覧・30日削除などのデータの扱い（純粋な関数）。
 */
import type { AnalysisResult, Level, RuleJudgement } from '../analysis/types';
import { COACH_RETENTION_DAYS, type AnalysisMeta, type Subject } from '../storage/types';
import { allJudgements, confidenceTier, isPendingVerification } from './present';

export function subjectKey(s: Subject): string {
  if (s.kind === 'self') return 'self';
  if (s.kind === 'none') return 'none';
  return `${s.kind}:${s.memberId}`;
}

/** 比べられるのは同じ人・同じストローク・同じ撮影方向だけ */
export function comparable(a: AnalysisMeta, b: AnalysisMeta): boolean {
  return (
    subjectKey(a.subject) === subjectKey(b.subject) &&
    a.conditions.stroke === b.conditions.stroke &&
    a.conditions.view === b.conditions.view
  );
}

/** 候補（同じ人・同じストローク）を新しい順に。撮影方向が違うものは selectable=false */
export function compareCandidates(base: AnalysisMeta, all: AnalysisMeta[]) {
  return all
    .filter((m) => subjectKey(m.subject) === subjectKey(base.subject) && m.conditions.stroke === base.conditions.stroke)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((m) => ({ meta: m, selectable: comparable(base, m) }));
}

/** 初期の2件：base と、それより前で比べられる直近の1件（なければ後のもの） */
export function defaultPair(base: AnalysisMeta, all: AnalysisMeta[]): [AnalysisMeta, AnalysisMeta] | null {
  const c = compareCandidates(base, all)
    .filter((x) => x.selectable && x.meta.id !== base.id)
    .map((x) => x.meta);
  if (!c.length) return null;
  const older = c.find((m) => m.createdAt <= base.createdAt) ?? c[0];
  return older.createdAt <= base.createdAt ? [older, base] : [base, older];
}

const SEVERITY: Record<Level, number> = { alert: 3, caution: 2, ok: 1, unknown: -1 };

export type CompareRow = {
  ruleId: string;
  metric: string;
  previous: RuleJudgement | null;
  current: RuleJudgement | null;
  /** 値の増減（表示用の矢印） */
  arrow: 'up' | 'down' | 'flat' | null;
  /** 目安に近づいた／離れた／変化なし／比べられない */
  change: 'better' | 'worse' | 'same' | null;
};

export function compareRows(previous: AnalysisResult, current: AnalysisResult): CompareRow[] {
  const prev = new Map(allJudgements(previous).map((j) => [j.ruleId, j]));
  const cur = allJudgements(current);
  const ids = [...new Set([...cur.map((j) => j.ruleId), ...prev.keys()])];
  return ids.map((ruleId) => {
    const p = prev.get(ruleId) ?? null;
    const c = cur.find((j) => j.ruleId === ruleId) ?? null;
    const metric = (c ?? p)!.metric;
    let arrow: CompareRow['arrow'] = null;
    let change: CompareRow['change'] = null;
    if (p?.value != null && c?.value != null) {
      const tol = Math.max(Math.abs(c.caution - c.alert) * 0.25, 1e-6);
      const d = c.value - p.value;
      arrow = Math.abs(d) < tol ? 'flat' : d > 0 ? 'up' : 'down';
    }
    // 確かめ待ちのルール（ゲート3 D1）は、良くなった・悪くなったを言わない（値の矢印だけ）
    const pending = (p && isPendingVerification(p)) || (c && isPendingVerification(c));
    if (p && c && !pending && p.level !== 'unknown' && c.level !== 'unknown') {
      if (SEVERITY[c.level] < SEVERITY[p.level]) change = 'better';
      else if (SEVERITY[c.level] > SEVERITY[p.level]) change = 'worse';
      else if (arrow === 'flat' || arrow == null) change = 'same';
      else {
        // 同じ判定の中で：below なら大きくなるほど目安から離れる側（良い側）
        const goodUp = c.direction === 'below';
        change = (arrow === 'up') === goodUp ? 'better' : 'worse';
      }
    }
    return { ruleId, metric, previous: p, current: c, arrow, change };
  });
}

export function hasLowConfidence(...results: AnalysisResult[]): boolean {
  return results.some((r) => {
    const t = confidenceTier(r);
    return t === 'low' || t === 'none';
  });
}

/** コーチの端末で会員の解析は作成から30日で消す（product-spec §4.6） */
export function expiredForCoach(meta: AnalysisMeta, now: Date = new Date()): boolean {
  if (meta.device !== 'coach' || meta.subject.kind === 'self') return false;
  return now.getTime() - new Date(meta.createdAt).getTime() > COACH_RETENTION_DAYS * 86400000;
}

/** S02 の一覧：プロフィール（自分／子ども）で絞り込み、新しい順 */
export function listForProfile(all: AnalysisMeta[], profile: string | 'all'): AnalysisMeta[] {
  return all
    .filter((m) => profile === 'all' || subjectKey(m.subject) === profile)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
