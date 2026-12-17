/**
 * ラリー結果の「球ごと」（S25）と「まとめ」（S26）。受け取った側（S28）でも同じ部品で同じ値を出す。
 * 良し悪しの色分け・点数・競争をあおる表示はしない。「—」と空欄には理由を1つ付ける。
 */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { G, Line, Rect } from 'react-native-svg';

import { notify } from '@/components/confirm';
import { rally as copy, fmt } from '@/copy/ja';
import { allRalliesLow, clock, filterShots, landingOf, lowQualityRallyCount, MISSING_REASON_SHORT, MISSING_REASON_TEXT, percent, shotRow, type Landing, type RallySharePayload } from '@/lib/rallyView';
import type { MissingReason, Shot, ShotStroke } from '@/rally';
import { colors, radius, rallyHud, spacing, typography } from '@/theme';

import { CourtMap } from './courtMap';
import { Button, Card, Chip, H2, Meta, Notice, Segmented, styles as ui } from './ui';

const tab = { fontVariant: ['tabular-nums' as const] };
const pad2 = (n: number) => String(n).padStart(2, '0');
const STROKES: ShotStroke[] = ['serve', 'forehand', 'backhand_one', 'backhand_two'];

function ReasonTag({ reason, label }: { reason: MissingReason | null; label?: string }) {
  if (!reason && !label) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={copy.s25.reasonHeading}
      onPress={() => reason && notify(`${copy.s25.reasonHeading}：${MISSING_REASON_TEXT[reason]}`)}
      hitSlop={8}
      style={{ borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.ink2, borderRadius: radius.sm, paddingHorizontal: 6, alignSelf: 'flex-start' }}
    >
      <Text style={[typography.tag, { color: colors.ink2 }]}>{label ?? (reason ? MISSING_REASON_SHORT[reason] : '')}</Text>
    </Pressable>
  );
}

export function ShotList({
  shots,
  currentSeq,
  onPress,
  onLongPress,
  limit,
  cuts,
}: {
  shots: Shot[];
  currentSeq?: number | null;
  onPress?: (s: Shot) => void;
  onLongPress?: (s: Shot) => void;
  /** 最初に出す行数（「n球すべて表示」で全部） */
  limit?: number;
  /** 撮る位置が変わった時刻（秒）。その前後の行の間に区切りを入れる */
  cuts?: number[];
}) {
  const [scope, setScope] = useState<'self' | 'all'>('self');
  const [type, setType] = useState<ShotStroke | null>(null);
  const [all, setAll] = useState(!limit);
  const list = filterShots(shots, scope, type);
  const shown = all ? list : list.slice(0, limit);
  const types = STROKES.filter((t) => shots.some((s) => s.by === 'self' && s.type === t));
  return (
    <View style={{ gap: spacing.sm }}>
      <Segmented value={scope} onChange={setScope} options={[{ value: 'self', label: copy.s25.filter.self }, { value: 'all', label: copy.s25.filter.all }]} />
      {types.length > 1 ? (
        <View style={ui.wrap}>
          {types.map((t) => (
            <Chip key={t} label={copy.shotType[t]} selected={type === t} onPress={() => setType(type === t ? null : t)} />
          ))}
        </View>
      ) : null}
      <Meta>{onLongPress ? `${copy.s25.tapHint}・${copy.s25.longPressHint}` : copy.s25.tapHint}</Meta>
      {shown.length === 0 ? <Meta>{copy.s25.empty}</Meta> : null}
      {shown.map((s, i) => {
        const r = shotRow(s);
        const cur = s.seq === currentSeq;
        const self = s.by === 'self';
        const prev = i > 0 ? shown[i - 1] : null;
        const cut = prev && cuts ? cuts.find((c) => prev.t < c && s.t >= c) : undefined;
        return (
          <View key={s.seq}>
          {cut != null ? <CutDivider at={cut} /> : null}
          <Pressable
            accessibilityRole="button"
            onPress={onPress ? () => onPress(s) : undefined}
            onLongPress={onLongPress && self ? () => onLongPress(s) : undefined}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.md,
              paddingVertical: spacing.sm,
              paddingHorizontal: spacing.sm,
              borderRadius: radius.md,
              backgroundColor: cur ? colors.primaryTint : 'transparent',
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: self ? rallyHud.band : colors.surfaceSunken, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={[typography.label, tab, { color: self ? '#FFFFFF' : colors.ink2 }]}>
                {self ? (s.playerShotNo != null ? pad2(s.playerShotNo) : s.lowQuality ? copy.quality.tag : copy.dash) : copy.hitter.opponent}
              </Text>
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <Text style={[typography.subheading, { color: colors.ink }]}>{r.title}</Text>
                {s.deep ? (
                  <View style={{ borderWidth: 1.5, borderColor: rallyHud.deepZoneHatch, backgroundColor: 'rgba(79,216,232,0.15)', borderRadius: radius.sm, paddingHorizontal: 6 }}>
                    <Text style={[typography.tag, { color: colors.ink }]}>{copy.deepTag}</Text>
                  </View>
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <Text style={[typography.caption, tab, { color: colors.ink2 }]}>
                  {`${fmt(copy.s25.rallyLabel, { rally: s.rally })}・${fmt(copy.s25.orderInRally, { order: s.orderInRally })}・${clock(s.t)}${r.flight ? `・${r.flight}` : ''}`}
                </Text>
                {r.typeReason ? <ReasonTag reason={r.typeReason} /> : null}
                {r.courseReason ? <ReasonTag reason={r.courseReason} /> : null}
                {r.outside ? <ReasonTag reason={null} label={copy.s25.outsideCourt} /> : null}
              </View>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 2, maxWidth: 110 }}>
              <Text style={[typography.subheading, tab, { color: s.speedKmh == null ? colors.inkMuted : colors.ink }]}>{r.speed}</Text>
              {r.speedReason ? <ReasonTag reason={r.speedReason} /> : null}
            </View>
          </Pressable>
          </View>
        );
      })}
      {!all && list.length > shown.length ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={[typography.label, { color: colors.primary, textDecorationLine: 'underline' }]}>{fmt(copy.s25.showAll, { count: list.length })}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** 球ごとの一覧の区切り：ここから撮る位置が変わった（控えめに、細い点線と小さな文字） */
function CutDivider({ at }: { at: number }) {
  return (
    <View accessibilityRole="text" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
      <View style={{ flex: 1, borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.inkMuted }} />
      <Text style={[typography.caption, { color: colors.ink2 }]}>{fmt(copy.s25.cutDivider, { at: clock(at) })}</Text>
      <View style={{ flex: 1, borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.inkMuted }} />
    </View>
  );
}

type SummaryLike = RallySharePayload['summary'];

function Stat({ label, children, sub }: { label: string; children: React.ReactNode; sub?: string }) {
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1, backgroundColor: colors.surfaceSunken, borderRadius: radius.md, padding: spacing.md, gap: 4 }}>
      <Text style={[typography.label, { color: colors.ink2 }]}>{label}</Text>
      {children}
      {sub ? <Text style={[typography.caption, { color: colors.ink2 }]}>{sub}</Text> : null}
    </View>
  );
}

function Big({ value, unit, prefix }: { value: string | number | null; unit?: string; prefix?: string }) {
  if (value == null) return <Text style={[typography.display, { color: colors.inkMuted }]}>{copy.dash}</Text>;
  return (
    <Text style={{ color: colors.ink }}>
      {prefix ? <Text style={{ fontSize: 15, fontWeight: '800' }}>{prefix}</Text> : null}
      <Text style={[typography.display, tab, { fontStyle: 'italic' }]}>{value}</Text>
      {unit ? <Text style={{ fontSize: 14, fontWeight: '700' }}>{unit}</Text> : null}
    </Text>
  );
}

/** コースの内訳の帯：クロス＝塗り、センター＝斜線、ストレート＝白（色だけで分けない） */
function CourseBar({ course }: { course: SummaryLike['course'] }) {
  const [w, setW] = useState(0);
  const total = course.cross + course.center + course.straight;
  const parts = [
    { key: 'cross', n: course.cross, fill: rallyHud.band, ink: '#FFFFFF', hatch: false },
    { key: 'center', n: course.center, fill: '#DCEFF5', ink: colors.ink, hatch: true },
    { key: 'straight', n: course.straight, fill: '#FFFFFF', ink: colors.ink, hatch: false },
  ];
  let x = 0;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: 28, borderRadius: radius.sm, borderWidth: 1.5, borderColor: rallyHud.band, overflow: 'hidden' }}>
      {w > 0 && total > 0 ? (
        <Svg width={w} height={26}>
          {parts.map((p) => {
            const pw = (p.n / total) * w;
            const x0 = x;
            x += pw;
            if (pw <= 0) return null;
            const lines = [];
            if (p.hatch) for (let k = -26; k < pw; k += 7) lines.push(<Line key={k} x1={x0 + k} y1={26} x2={x0 + k + 26} y2={0} stroke="#5B8FA8" strokeWidth={1.2} />);
            return (
              <G key={p.key}>
                <Rect x={x0} y={0} width={pw} height={26} fill={p.fill} />
                {lines}
              </G>
            );
          })}
        </Svg>
      ) : null}
      {w > 0 && total > 0 ? (
        <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
          {parts.map((p) =>
            p.n > 0 ? (
              <View key={p.key} style={{ width: (p.n / total) * w, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={[typography.label, tab, { color: p.ink }]}>{p.n}</Text>
              </View>
            ) : null,
          )}
        </View>
      ) : null}
    </View>
  );
}

/**
 * 打った球をうまく見分けられなかったラリーの案内（品質チェック RA-2・CEO 決定）。
 * all：すべてのラリーがそう（何球目・打球数・球速はどこにも出さない）。onGuide があれば撮り方の画面へのボタン
 */
export function RallyQualityNotice({ shots, onGuide, scope = 'summary' }: { shots: Shot[]; onGuide?: () => void; scope?: 'summary' | 'rally' }) {
  const low = lowQualityRallyCount(shots);
  if (!low) return null;
  const all = allRalliesLow(shots);
  const head = scope === 'rally' ? copy.quality.rallyNote : all ? `${copy.quality.allLow.title}。${copy.quality.allLow.body}` : fmt(copy.quality.summaryNote, { count: low });
  return (
    <View style={{ gap: spacing.sm }}>
      <Notice tone="warn">{`${head}\n${copy.quality.guideHint}`}</Notice>
      {onGuide ? <Button kind="secondary" title={copy.quality.guideAction} onPress={onGuide} /> : null}
    </View>
  );
}

export function RallySummaryPanel({
  summary,
  shots,
  onPressShot,
  onGuide,
  conditions,
}: {
  summary: SummaryLike;
  shots: Shot[];
  onPressShot?: (seq: number) => void;
  /** 撮り方の画面へ（見分けられなかったラリーがあるとき） */
  onGuide?: () => void;
  conditions?: {
    date: string;
    fps: number;
    courtSource: 'auto' | 'manual';
    engineVersion: string;
    excludedRanges: { start: number; end: number }[];
    /** 撮る位置が変わった時刻（秒） */
    cuts?: number[];
    /** カメラの動きに合わせてコートを追った */
    cameraFollowed?: boolean;
  };
}) {
  const sm = summary;
  const pct = percent(sm.deep.count, sm.deep.of);
  const byType = (Object.entries(sm.selfShotsByType) as [keyof SummaryLike['selfShotsByType'], number][]).filter(([, n]) => n > 0);
  const returns = shots.filter((s) => s.by === 'self' && s.isReturn).length;
  const landings: Landing[] = shots.filter((s) => s.by === 'self' && s.bounce && s.bounce.y > 0).map((s) => landingOf(s));
  const noLanding = shots.filter((s) => s.by === 'self' && !s.lowQuality && s.type !== 'serve' && !s.bounce).length;
  const refLandings = landings.filter((l) => l.reference).length;
  const maxShot = sm.speed.maxShotSeq != null ? shots.find((s) => s.seq === sm.speed.maxShotSeq) : null;
  // すべてのラリーが見分けられなかった：打球数・推定の平均球速・深い球・コースは出さず、案内と参考の着地点だけ
  const allLow = allRalliesLow(shots);
  return (
    <View style={{ gap: spacing.md }}>
      <Card>
        <H2>{copy.s26.title}</H2>
        <RallyQualityNotice shots={shots} onGuide={onGuide} />
        {allLow ? null : (
        <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Stat label={copy.s26.shots.label} sub={fmt(copy.s26.shots.sub, { rallies: sm.rallyCount, longest: sm.longestRally })}>
            <Big value={sm.selfShots} unit="球" />
          </Stat>
          <Stat label={copy.s26.speed.avgLabel} sub={sm.speed.avgKmh == null ? copy.s26.speed.tooFew : fmt(copy.s26.speed.measured, { total: sm.speed.total, measured: sm.speed.measured })}>
            <Big value={sm.speed.avgKmh} prefix="約" unit="km/h" />
          </Stat>
          <Stat label={copy.s26.deep.label} sub={`${copy.s26.deep.zone}\n${sm.deep.of > 0 ? fmt(copy.deep.withPercent, { count: sm.deep.count, of: sm.deep.of, percent: pct ?? 0 }) : copy.deep.noDenominator}`}>
            <Big value={pct} unit="%" />
          </Stat>
          <Stat label={copy.s26.speed.opponentServe} sub={fmt(copy.s26.shots.opponent, { count: sm.opponentShots })}>
            <Big value={sm.opponentServeAvgKmh} prefix="約" unit="km/h" />
          </Stat>
        </View>
        {sm.speed.maxKmh != null ? (
          <Pressable accessibilityRole="button" disabled={!onPressShot || !maxShot} onPress={() => maxShot && onPressShot?.(maxShot.seq)} style={{ minHeight: 36, justifyContent: 'center' }}>
            <Text style={[typography.bodySmall, { color: colors.ink }]}>
              {`${copy.s26.speed.maxLabel}：${fmt(copy.speed.value, { kmh: sm.speed.maxKmh })}${maxShot?.playerShotNo ? `（${fmt(copy.s26.speed.maxShot, { n: maxShot.playerShotNo })}）` : ''}`}
            </Text>
          </Pressable>
        ) : null}
        <Text style={[typography.subheading, { color: colors.ink }]}>{copy.s26.course.label}</Text>
        <CourseBar course={sm.course} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
          <Text style={[typography.bodySmall, { color: colors.ink }]}>{`■ ${copy.course.cross} ${sm.course.cross}`}</Text>
          <Text style={[typography.bodySmall, { color: colors.ink }]}>{`▨ ${copy.course.center} ${sm.course.center}`}</Text>
          <Text style={[typography.bodySmall, { color: colors.ink }]}>{`□ ${copy.course.straight} ${sm.course.straight}`}</Text>
          <Text style={[typography.bodySmall, { color: colors.ink2 }]}>{`${copy.s26.course.blank} ${sm.course.unknown}`}</Text>
        </View>
        <Meta>{copy.s26.course.blankNote}</Meta>
        <Text style={[typography.subheading, { color: colors.ink }]}>{copy.s26.shots.byType}</Text>
        <View style={ui.wrap}>
          {byType.map(([k, n]) => (
            <View key={k} style={{ backgroundColor: colors.surfaceSunken, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: 4 }}>
              <Text style={[typography.label, { color: colors.ink }]}>{`${k === 'other' ? copy.shotTypeOther : copy.shotType[k]} ${n}`}</Text>
            </View>
          ))}
          {returns > 0 ? (
            <View style={{ backgroundColor: colors.surfaceSunken, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: 4 }}>
              <Text style={[typography.label, { color: colors.ink }]}>{`${copy.returnOnly} ${returns}`}</Text>
            </View>
          ) : null}
        </View>
        <Notice>{copy.s26.shotsNote}</Notice>
        </>
        )}
      </Card>

      <Card>
        <H2>{allLow ? copy.quality.landingRef : copy.s26.landing.title}</H2>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ backgroundColor: rallyHud.band, borderRadius: radius.md, padding: 6 }}>
            <CourtMap width={150} height={300} landings={landings} onPressLanding={onPressShot} />
          </View>
          <View style={{ flex: 1, gap: spacing.sm }}>
            {landings.length > refLandings ? <Meta>{`● ${copy.s26.landing.legend}`}</Meta> : null}
            {refLandings > 0 ? <Meta>{`◌ ${copy.quality.tag}：${fmt(copy.quality.landingCount, { count: refLandings })}`}</Meta> : null}
            <Meta>{`▨ ${copy.s26.landing.deepZone}（${copy.deep.zone}）`}</Meta>
            {noLanding > 0 ? <Meta>{fmt(copy.s26.landing.missing, { count: noLanding })}</Meta> : null}
            {onPressShot ? <Meta>{copy.s26.landing.tapHint}</Meta> : null}
            <Meta>{copy.courseHelp}</Meta>
          </View>
        </View>
      </Card>

      {conditions ? (
        <Card>
          <H2>{copy.s26.conditions.heading}</H2>
          <Meta>{fmt(copy.s26.conditions.date, { date: conditions.date })}</Meta>
          <Meta>{fmt(copy.s26.conditions.fps, { fps: conditions.fps })}</Meta>
          <Meta>{conditions.courtSource === 'manual' ? copy.s26.conditions.courtManual : copy.s26.conditions.courtAuto}</Meta>
          {conditions.cameraFollowed ? <Meta>{copy.s26.conditions.cameraFollowed}</Meta> : null}
          {conditions.cuts?.length ? <Meta>{fmt(copy.s26.conditions.cuts, { count: conditions.cuts.length, at: conditions.cuts.map(clock).join('、') })}</Meta> : null}
          {conditions.excludedRanges.map((r) => (
            <Meta key={r.start}>{fmt(copy.s22.cameraMovedExcluded, { start: clock(r.start), end: clock(r.end) })}</Meta>
          ))}
          <Meta>{fmt(copy.s26.conditions.engine, { version: conditions.engineVersion })}</Meta>
        </Card>
      ) : null}
      {copy.s26.notes.map((n) => (
        <Notice key={n}>{n}</Notice>
      ))}
    </View>
  );
}

/** 「推定」の札をタップしたときの説明（算出のしかた） */
export function speedHelpText(): string {
  return [copy.speed.help.title, ...copy.speed.help.body].join('\n\n');
}
