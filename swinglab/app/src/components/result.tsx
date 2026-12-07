/**
 * 結果画面（S07〜S09・S11）の部品：条件の帯、件数カード、優先3点、値のメーター、項目カード（論文の枠とアプリの目安の枠を分ける）、
 * コーチだけの「根拠を見る」欄、部位マップ。
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, Path, Pattern, Rect, Text as SvgText } from 'react-native-svg';

import type { AnalysisResult, BodyRegion, Conditions, RuleCategory, RuleJudgement, RulesFile } from '@/analysis/types';
import {
  bodyRegionLabel,
  categoryLabel,
  categoryShortLabel,
  common,
  confidenceLabel,
  evidence as evidenceCopy,
  fmt,
  guide,
  handLabel,
  rules as ruleCopy,
  strokeLabel,
  verdictLabel,
  viewLabel,
} from '@/copy/ja';
import { missing } from '@/copy/missing';
import { formatClock, formatMonthDay } from '@/lib/format';
import {
  displayLevel,
  displayOf,
  effectiveLevel,
  guideText,
  judgementText,
  juniorNoteFor,
  meterModel,
  meterPos,
  nearThreshold,
  referenceIds,
  referenceLine,
  ruleTitle,
  valueText,
  verifiedReferences,
  type ConfidenceTier,
  type Counts,
  type DisplayLevel,
} from '@/lib/present';
import { colors, meter, radius, spacing, typography, verdict } from '@/theme';

import { Button, Card, Chip, Meta, num, styles as ui, VerdictBadge, VerdictIcon } from './ui';

export function ConditionChips({
  conditions,
  date,
  tier,
}: {
  conditions: Conditions;
  date?: string;
  tier: ConfidenceTier;
}) {
  return (
    <View style={ui.wrap}>
      <Chip label={strokeLabel[conditions.stroke]} style={s.smallChip} />
      <Chip label={handLabel[conditions.hand]} style={s.smallChip} />
      <Chip label={`${viewLabel[conditions.view]}撮影`} style={s.smallChip} />
      {date ? <Chip label={formatMonthDay(date)} style={s.smallChip} /> : null}
      <View
        style={[
          s.smallChip,
          ui.chip,
          { backgroundColor: tier === 'low' || tier === 'none' ? verdict.caution.tint : colors.primaryTint },
        ]}
      >
        <Text style={[typography.label, { color: tier === 'low' || tier === 'none' ? verdict.caution.ink : colors.primary }]}>
          {confidenceLabel[tier]}
        </Text>
      </View>
    </View>
  );
}

const COUNT_ORDER: DisplayLevel[] = ['alert', 'caution', 'reference', 'ok', 'unknown'];

export function CountCard({ category, counts, onPress }: { category: RuleCategory; counts: Counts; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [ui.card, { flex: 1, minWidth: 150 }, pressed && { opacity: 0.8 }]}
    >
      <Text style={[typography.heading, { color: colors.ink }]}>{categoryLabel[category]}</Text>
      {COUNT_ORDER.filter((l) => l !== 'reference' || counts.reference > 0).map((l) => {
        const n = counts[l];
        const zero = n === 0;
        return (
          <View key={l} style={[ui.rowBetween, { minHeight: 30 }]} accessibilityLabel={`${l === 'reference' ? missing.s07.reference : verdictLabel[l as keyof typeof verdictLabel]} ${n}`}>
            <View style={ui.rowStart}>
              <VerdictIcon level={l} size={20} />
              <Text style={[typography.body, { color: zero ? colors.inkMuted : colors.ink }]}>
                {l === 'reference' ? missing.s07.reference : verdictLabel[l as keyof typeof verdictLabel]}
              </Text>
            </View>
            <Text style={[typography.subheading, num, { color: zero ? colors.inkMuted : colors.ink, fontWeight: zero ? '400' : '800' }]}>
              {n}
            </Text>
          </View>
        );
      })}
    </Pressable>
  );
}

export function PriorityList({
  items,
  tier,
  onScene,
  heading,
}: {
  items: RuleJudgement[];
  tier: ConfidenceTier;
  onScene: (j: RuleJudgement) => void;
  heading: string;
}) {
  return (
    <Card>
      <Text style={[typography.heading, { color: colors.ink }]}>{heading}</Text>
      {items.map((j, i) => (
        <View key={j.ruleId} style={[s.prioRow, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}>
          <View style={s.numCircle}>
            <Text style={[typography.label, { color: colors.inkInverse }]}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={[ui.rowStart, { flexWrap: 'wrap' }]}>
              <View style={s.catTag}>
                <Text style={[typography.tag, { color: colors.ink2 }]}>{categoryShortLabel[j.category]}</Text>
              </View>
              <Text style={[typography.subheading, { color: colors.ink, flexShrink: 1 }]}>{ruleTitle(j.ruleId)}</Text>
            </View>
            {j.t != null ? (
              <Button kind="link" title={fmt(common.seeSceneAt, { time: formatClock(j.t) })} onPress={() => onScene(j)} />
            ) : null}
          </View>
          <VerdictBadge level={displayLevel(j, tier)} small />
        </View>
      ))}
    </Card>
  );
}

// ───────── 値のメーター ─────────

export function ValueMeter({ j }: { j: RuleJudgement }) {
  const [w, setW] = useState(0);
  const m = meterModel(j);
  const unit = displayOf(j.metric)?.unit ?? '';
  const H = 14;
  const pinX = m.value != null ? meterPos(m, m.value) * w : null;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ paddingTop: 34 }}>
      {w > 0 ? (
        <Svg width={w} height={H + 30}>
          <Defs>
            <Pattern id="hatchC" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <Rect width={8} height={8} fill={meter.cautionZone.b} />
              <Rect width={4} height={8} fill={meter.cautionZone.a} />
            </Pattern>
            <Pattern id="hatchA" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <Rect width={8} height={8} fill={meter.alertZone.b} />
              <Rect width={4} height={8} fill={meter.alertZone.a} />
            </Pattern>
          </Defs>
          <Rect x={0} y={0} width={w} height={H} rx={H / 2} fill={meter.track} />
          {m.zones.map((z, i) => (
            <Rect
              key={i}
              x={meterPos(m, z.from) * w}
              y={0}
              width={Math.max(0, (meterPos(m, z.to) - meterPos(m, z.from)) * w)}
              height={H}
              fill={z.level === 'ok' ? meter.okZone : z.level === 'caution' ? 'url(#hatchC)' : 'url(#hatchA)'}
            />
          ))}
          {m.ticks.map((t, i) => (
            <SvgText
              key={i}
              x={Math.min(w - 2, Math.max(2, meterPos(m, t) * w))}
              y={H + 18}
              fontSize={13}
              fill={colors.inkMuted}
              textAnchor={i === 0 ? 'start' : i === m.ticks.length - 1 ? 'end' : 'middle'}
            >
              {`${Number(t.toFixed(displayOf(j.metric)?.decimals ?? 0))}${unit === '°' ? '°' : ''}`}
            </SvgText>
          ))}
          {pinX != null ? (
            <G>
              <Rect x={pinX - 3} y={-4} width={6} height={H + 8} fill="#FFFFFF" />
              <Rect x={pinX - 2} y={-3} width={4} height={H + 6} fill={meter.pin} />
            </G>
          ) : null}
        </Svg>
      ) : null}
      {pinX != null ? (
        <View style={[s.pinLabel, { left: Math.min(Math.max(0, pinX - 30), Math.max(0, w - 60)) }]}>
          <Text style={[typography.label, num, { color: colors.inkInverse }]}>{valueText(j.metric, j.value)}</Text>
        </View>
      ) : null}
    </View>
  );
}

// ───────── 論文の枠／アプリの目安の枠（別の箱にする） ─────────

export function LiteratureBox({ children }: { children: string }) {
  return (
    <View style={s.litBox}>
      <View style={[s.tag, { backgroundColor: colors.literatureTint }]}>
        <Text style={[typography.tag, { color: colors.literatureInk }]}>{guide.literatureHeading}</Text>
      </View>
      <Text style={[typography.bodySmall, { color: colors.ink }]}>{children}</Text>
    </View>
  );
}

export function AppGuideBox({ j }: { j: RuleJudgement }) {
  return (
    <View style={s.appBox}>
      <View style={[s.tag, { backgroundColor: colors.appGuideTint, borderWidth: 1, borderColor: colors.border }]}>
        <Text style={[typography.tag, { color: colors.appGuideInk }]}>{guide.heading}</Text>
      </View>
      <Text style={[typography.bodySmall, { color: colors.ink }]}>{guideText(j)}</Text>
      {nearThreshold(j) && effectiveLevel(j) !== 'unknown' ? <Meta>{guide.nearThreshold}</Meta> : null}
      <Meta>{guide.provisional}</Meta>
    </View>
  );
}

/** コーチの画面だけ：rules.json の原文と確認済みの文献（CEO決定） */
export function EvidencePanel({ j, rules }: { j: RuleJudgement; rules: RulesFile }) {
  const [open, setOpen] = useState(false);
  const refs = verifiedReferences(rules, j.evidence);
  const note = ruleCopy[j.ruleId]?.coachNote;
  return (
    <View style={{ gap: spacing.sm }}>
      <Button kind="link" title={open ? evidenceCopy.close : evidenceCopy.open} onPress={() => setOpen(!open)} />
      {open ? (
        <View style={s.evidence}>
          <Meta>{evidenceCopy.coachOnly}</Meta>
          {note ? (
            <View style={{ gap: 2 }}>
              <Text style={[typography.subheading, { color: colors.coach }]}>{guide.coachHeading}</Text>
              <Text style={[typography.bodySmall, { color: colors.ink }]}>{note}</Text>
            </View>
          ) : null}
          <View style={s.litBox}>
            <Text style={[typography.subheading, { color: colors.literatureInk }]}>{evidenceCopy.literatureHeading}</Text>
            <Meta>{evidenceCopy.literatureLead}</Meta>
            <Text style={[typography.bodySmall, { color: colors.ink }]}>{j.literatureFinding}</Text>
          </View>
          <View style={s.appBox}>
            <Text style={[typography.subheading, { color: colors.ink2 }]}>{evidenceCopy.thresholdHeading}</Text>
            <Meta>{evidenceCopy.thresholdLead}</Meta>
            <Text style={[typography.bodySmall, { color: colors.ink }]}>{fmt(evidenceCopy.thresholdValues, { guide: guideText(j) })}</Text>
            <Text style={[typography.bodySmall, { color: colors.ink }]}>{fmt(evidenceCopy.minConfidence, { value: j.minConfidence })}</Text>
            <Text style={[typography.label, { color: colors.ink2 }]}>{evidenceCopy.thresholdReasonLabel}</Text>
            <Text style={[typography.bodySmall, { color: colors.ink }]}>{j.appThresholdRationale}</Text>
          </View>
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.subheading, { color: colors.ink }]}>{evidenceCopy.referencesHeading}</Text>
            <Meta>{evidenceCopy.referencesLead}</Meta>
            {refs.length === 0 ? <Meta>{evidenceCopy.noReferences}</Meta> : null}
            {refs.map((r) => (
              <View key={r.id} style={{ gap: 2 }}>
                <Text selectable style={[typography.caption, { color: colors.ink }]}>
                  {referenceLine(r)}
                </Text>
                {referenceIds(r).map((x) => (
                  <Text key={x} selectable style={[typography.caption, { color: colors.ink2 }]}>
                    {x}
                  </Text>
                ))}
              </View>
            ))}
          </View>
          <Meta>{evidenceCopy.memberTalk}</Meta>
        </View>
      ) : null}
    </View>
  );
}

// ───────── 1項目のカード（S08・S09） ─────────

export function RuleCard({
  j,
  result,
  rules,
  tier,
  isCoach,
  isJunior,
  onScene,
  compact,
}: {
  j: RuleJudgement;
  result: AnalysisResult;
  rules: RulesFile;
  tier: ConfidenceTier;
  isCoach: boolean;
  isJunior: boolean;
  onScene?: (j: RuleJudgement) => void;
  /** 問題なしの行など、短く出すとき */
  compact?: boolean;
}) {
  const level = displayLevel(j, tier);
  const copy = ruleCopy[j.ruleId];
  const junior = juniorNoteFor(j.ruleId, isJunior);
  const accent = level === 'unknown' ? undefined : level === 'reference' ? verdict.caution.border : verdict[level].color;
  const flagged = level === 'alert' || level === 'caution' || level === 'reference';
  return (
    <Card accent={accent} dashed={level === 'unknown'}>
      <View style={ui.rowBetween}>
        <View style={{ flex: 1, gap: 2 }}>
          <Meta>{bodyRegionLabel[j.bodyRegion]}</Meta>
          <Text style={[typography.subheading, { color: colors.ink }]}>{ruleTitle(j.ruleId)}</Text>
        </View>
        <VerdictBadge level={level} small={compact} />
      </View>
      <Text style={[typography.bodySmall, { color: colors.ink2 }]}>{judgementText(j, result.conditions, rules)}</Text>
      {j.value != null && !compact ? (
        <View style={{ gap: 4 }}>
          <View style={ui.rowBetween}>
            <Meta>
              {guide.yourValue}（{guide.estimated}）
            </Meta>
            <Text style={[typography.value, num, { color: colors.ink }]}>{valueText(j.metric, j.value)}</Text>
          </View>
          <ValueMeter j={j} />
        </View>
      ) : null}
      {!compact ? <AppGuideBox j={j} /> : null}
      {!compact && copy ? <LiteratureBox>{copy.whyItMatters}</LiteratureBox> : null}
      {flagged && copy && !compact ? (
        <View style={{ gap: 4 }}>
          <Text style={[typography.subheading, { color: colors.ink }]}>{guide.practiceHeading}</Text>
          {copy.tryThis.map((t) => (
            <Text key={t} style={[typography.bodySmall, { color: colors.ink }]}>
              ・{t}
            </Text>
          ))}
        </View>
      ) : null}
      {junior ? (
        <View style={[s.juniorBox]}>
          <Text style={[typography.bodySmall, { color: colors.ink }]}>{junior}</Text>
        </View>
      ) : null}
      {j.t != null && onScene && effectiveLevel(j) !== 'unknown' ? (
        <Button kind="link" title={fmt(common.seeSceneAt, { time: formatClock(j.t) })} onPress={() => onScene(j)} />
      ) : null}
      {isCoach && !compact ? <EvidencePanel j={j} rules={rules} /> : null}
    </Card>
  );
}

// ───────── 体の部位マップ（S08） ─────────

const REGION_POS: Record<Exclude<BodyRegion, 'whole_chain'>, { x: number; y: number; side: 'lead' | 'center' }> = {
  shoulder: { x: 128, y: 70, side: 'lead' },
  elbow: { x: 142, y: 112, side: 'lead' },
  wrist: { x: 150, y: 150, side: 'lead' },
  lower_back: { x: 100, y: 128, side: 'center' },
  hip: { x: 84, y: 160, side: 'center' },
  knee: { x: 88, y: 222, side: 'center' },
};

export function BodyMap({
  levels,
  hand,
}: {
  levels: Partial<Record<BodyRegion, DisplayLevel>>;
  hand: 'right' | 'left';
}) {
  // 正面のシルエット。画面の右側＝本人の左。右利きなら利き腕は画面の左側に来るよう反転する
  const flip = hand === 'right';
  const X = (x: number) => (flip ? 200 - x : x);
  const entries = (Object.keys(REGION_POS) as Exclude<BodyRegion, 'whole_chain'>[]).filter((r) => levels[r]);
  const leadArmPath = flip
    ? 'M70 62 L52 70 L44 120 L40 160 L50 162 L56 122 L66 84 Z'
    : 'M130 62 L148 70 L156 120 L160 160 L150 162 L144 122 L134 84 Z';
  return (
    <View style={[ui.rowStart, { alignItems: 'flex-start', flexWrap: 'wrap' }]}>
      <Svg width={200} height={280} viewBox="0 0 200 280" accessibilityLabel="体の部位マップ">
        <Circle cx={100} cy={30} r={20} fill="#E3E7EA" stroke="#9AA4AE" strokeWidth={1.5} />
        <Path
          d="M70 58 Q100 50 130 58 L148 70 L156 120 L160 160 L150 162 L144 122 L134 84 L132 150 L128 200 L124 268 L106 268 L102 170 L98 170 L94 268 L76 268 L72 200 L68 150 L66 84 L56 122 L50 162 L40 160 L44 120 L52 70 Z"
          fill="#E3E7EA"
          stroke="#9AA4AE"
          strokeWidth={1.5}
        />
        <Path d={leadArmPath} fill="#FFF3B0" stroke="#9AA4AE" strokeWidth={1.5} />
        {entries.map((r) => {
          const p = REGION_POS[r];
          const lvl = levels[r]!;
          const v = lvl === 'reference' ? 'caution' : lvl;
          const big = lvl === 'alert';
          const cx = p.side === 'lead' ? X(p.x) : p.x;
          const rr = big ? 17 : 13;
          return (
            <G key={r}>
              <Circle
                cx={cx}
                cy={p.y}
                r={rr}
                fill={big ? verdict.alert.color : '#FFFFFF'}
                stroke={big ? '#FFFFFF' : verdict[v].color}
                strokeWidth={big ? 3 : 2.5}
                strokeDasharray={v === 'unknown' ? '3 2' : undefined}
              />
              {big ? (
                <Path
                  d={`M${cx} ${p.y - 8} v9 M${cx} ${p.y + 5} v2`}
                  stroke="#FFFFFF"
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              ) : (
                <SvgText x={cx} y={p.y + 5} fontSize={14} fontWeight="800" fill={verdict[v].ink} textAnchor="middle">
                  {v === 'ok' ? '✓' : v === 'unknown' ? '?' : '!'}
                </SvgText>
              )}
              <SvgText
                x={cx + (p.side === 'lead' && flip ? -rr - 4 : rr + 4)}
                y={p.y + 5}
                fontSize={13}
                fontWeight="700"
                fill={colors.ink}
                textAnchor={p.side === 'lead' && flip ? 'end' : 'start'}
              >
                {bodyRegionLabel[r]}
              </SvgText>
            </G>
          );
        })}
        <Line x1={0} y1={279} x2={0} y2={279} />
      </Svg>
      <View style={{ gap: spacing.sm, flex: 1, minWidth: 140, paddingTop: spacing.lg }}>
        {(['alert', 'caution', 'reference', 'unknown', 'ok'] as DisplayLevel[]).map((lvl) => {
          const names = entries.filter((r) => levels[r] === lvl).map((r) => bodyRegionLabel[r]);
          if (!names.length) return null;
          return (
            <View key={lvl} style={ui.rowStart}>
              <VerdictIcon level={lvl} size={18} />
              <Text style={[typography.label, { color: colors.ink }]}>
                {lvl === 'reference' ? missing.s07.reference : verdictLabel[lvl as keyof typeof verdictLabel]}：
              </Text>
              <Text style={[typography.bodySmall, { color: colors.ink, flexShrink: 1 }]}>{names.join('・')}</Text>
            </View>
          );
        })}
        <Meta>{fmt(missing.s07.bodyMapLegendDominant, { hand: missing.s07.handSide[hand] })}</Meta>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  smallChip: { minHeight: 36, paddingHorizontal: spacing.md },
  prioRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  numCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catTag: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    backgroundColor: colors.bg,
  },
  pinLabel: {
    position: 'absolute',
    top: 0,
    minWidth: 60,
    paddingHorizontal: spacing.sm,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tag: { alignSelf: 'flex-start', borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 1 },
  litBox: { backgroundColor: colors.literatureBox, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  appBox: { backgroundColor: colors.surfaceSunken, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  evidence: {
    borderWidth: 1.5,
    borderColor: colors.coach,
    backgroundColor: colors.coachTint,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.md,
  },
  juniorBox: {
    borderWidth: 1.5,
    borderColor: verdict.caution.border,
    backgroundColor: verdict.caution.tint,
    borderRadius: radius.md,
    padding: spacing.md,
  },
});
