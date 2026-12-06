/** S12 過去との比較：同じ人・同じストローク・同じ撮影方向の端末内の解析を2件並べる */
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { StageButton } from '@/components/frameStage';
import { SkeletonThumb } from '@/components/skeleton';
import { Body, Card, H2, Loading, Meta, Notice, Screen, VerdictBadge } from '@/components/ui';
import { common, fmt, s10, s12, strokeLabel, viewLabel } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { compareCandidates, compareRows, defaultPair, hasLowConfidence } from '@/lib/compare';
import { formatDateTime, formatSec } from '@/lib/format';
import { confidenceTier, displayLevel, ruleTitle, valueText } from '@/lib/present';
import { useApp } from '@/state/app';
import { getAnalysis, listAnalyses } from '@/storage/analyses';
import type { AnalysisMeta, AnalysisRecord } from '@/storage/types';
import { colors, radius, spacing, typography } from '@/theme';

const ARROW = { up: '↑', down: '↓', flat: '→' } as const;

export default function Compare() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { dataVersion } = useApp();
  const [all, setAll] = useState<AnalysisMeta[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [pair, setPair] = useState<[AnalysisRecord, AnalysisRecord] | null>(null);

  useEffect(() => {
    let alive = true;
    listAnalyses().then((list) => {
      if (!alive) return;
      setAll(list);
      const base = list.find((m) => m.id === id);
      const def = base ? defaultPair(base, list) : null;
      setPicked(def ? def.map((m) => m.id) : base ? [base.id] : []);
    });
    return () => {
      alive = false;
    };
  }, [id, dataVersion]);

  useEffect(() => {
    let alive = true;
    if (picked.length !== 2) return;
    Promise.all(picked.map((p) => getAnalysis(p))).then(([a, b]) => {
      if (!alive || !a || !b) return;
      // 古い方を「前回」
      setPair(a.createdAt <= b.createdAt ? [a, b] : [b, a]);
    });
    return () => {
      alive = false;
    };
  }, [picked]);

  if (!all) return <Loading />;
  const base = all.find((m) => m.id === id);
  if (!base) {
    return (
      <Screen>
        <Notice tone="warn">{missing.s07.notFound}</Notice>
      </Screen>
    );
  }
  const candidates = compareCandidates(base, all);
  const selectable = candidates.filter((c) => c.selectable);

  const toggle = (mid: string) =>
    setPicked((cur) => (cur.includes(mid) ? cur.filter((x) => x !== mid) : [...cur, mid].slice(-2)));

  return (
    <>
      <Stack.Screen options={{ title: s12.title }} />
      <Screen>
        {selectable.length < 2 ? (
          <Card>
            <Body>{s12.empty}</Body>
          </Card>
        ) : (
          <>
            <H2>{s12.pickTwo}</H2>
            <Meta>{missing.s12.pickHint}</Meta>
            <View style={{ gap: spacing.xs }}>
              {candidates.map(({ meta, selectable: ok }) => {
                const on = picked.includes(meta.id);
                return (
                  <Pressable
                    key={meta.id}
                    disabled={!ok}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: !ok }}
                    onPress={() => toggle(meta.id)}
                    style={{
                      minHeight: 52,
                      padding: spacing.md,
                      borderRadius: radius.md,
                      borderWidth: on ? 2 : 1,
                      borderColor: on ? colors.primary : colors.border,
                      backgroundColor: on ? colors.primaryTint : colors.surface,
                      opacity: ok ? 1 : 0.55,
                    }}
                  >
                    <Text style={[typography.label, { color: colors.ink }]}>
                      {formatDateTime(meta.createdAt)}　{strokeLabel[meta.conditions.stroke]}・{viewLabel[meta.conditions.view]}
                      {on ? `　${missing.s12.selected}` : ''}
                    </Text>
                    {!ok ? <Meta>{s12.notComparable}</Meta> : null}
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        {pair && picked.length === 2 && pair.every((r) => picked.includes(r.id)) ? <CompareTable pair={pair} /> : null}
      </Screen>
    </>
  );
}

function CompareTable({ pair }: { pair: [AnalysisRecord, AnalysisRecord] }) {
  const [prev, cur] = pair;
  const [offset, setOffset] = useState(0);
  const [playing, setPlaying] = useState(false);
  // 1/4 倍速で、打球の少し前から後まで
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setOffset((o) => {
        const lo = -Math.min(prev.result.phases.impactFrame, cur.result.phases.impactFrame, Math.round(cur.track.fps * 0.6));
        const hi = Math.min(prev.track.frames.length - 1 - prev.result.phases.impactFrame, cur.track.frames.length - 1 - cur.result.phases.impactFrame, Math.round(cur.track.fps * 0.3));
        return o >= hi || o < lo ? lo : o + 1;
      });
    }, 1000 / Math.max(1, cur.track.fps * 0.25));
    return () => clearInterval(timer);
  }, [playing, prev, cur]);
  const rows = compareRows(prev.result, cur.result);
  const tierP = confidenceTier(prev.result);
  const tierC = confidenceTier(cur.result);
  const versionDiffers = prev.result.rulesVersion !== cur.result.rulesVersion;
  // 打球のコマを 0 にそろえて、前後を同じだけ動かす
  const clampF = (r: AnalysisRecord, o: number) => Math.min(r.track.frames.length - 1, Math.max(0, r.result.phases.impactFrame + o));
  const minOff = -Math.min(prev.result.phases.impactFrame, cur.result.phases.impactFrame);
  const maxOff = Math.min(prev.track.frames.length - 1 - prev.result.phases.impactFrame, cur.track.frames.length - 1 - cur.result.phases.impactFrame);
  const thumb = (r: AnalysisRecord) => (
    <View style={{ flex: 1, gap: spacing.xs, alignItems: 'center' }}>
      <SkeletonThumb
        frame={r.track.frames[clampF(r, offset)]}
        hand={r.conditions.hand}
        width={150}
        height={200}
        aspect={r.track.width && r.track.height ? r.track.width / r.track.height : 9 / 16}
      />
      <Meta>{formatDateTime(r.createdAt)}</Meta>
    </View>
  );
  return (
    <View style={{ gap: spacing.md }}>
      {hasLowConfidence(prev.result, cur.result) ? <Notice tone="warn">{s12.lowConfidenceMark}</Notice> : null}
      {versionDiffers ? <Notice>{fmt(common.versionDiffers, { a: prev.result.rulesVersion, b: cur.result.rulesVersion })}</Notice> : null}
      <Card>
        <H2>{s12.syncedPlay}</H2>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, backgroundColor: colors.videoBg, borderRadius: radius.md, padding: spacing.sm }}>
          <StageButton icon="stepBack" label={common.back} disabled={offset <= minOff} onPress={() => setOffset(Math.max(minOff, offset - 1))} />
          <StageButton icon={playing ? 'pause' : 'play'} label={playing ? missing.s10.pause : missing.s10.play} onPress={() => setPlaying(!playing)} />
          <StageButton icon="stepFwd" label={common.next} disabled={offset >= maxOff} onPress={() => setOffset(Math.min(maxOff, offset + 1))} />
        </View>
        <Meta>{offset === 0 ? s10.impactLabel : fmt(s10.time, { sec: formatSec(offset / Math.max(1, cur.track.fps)) })}</Meta>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Text style={[typography.label, { color: colors.ink2 }]}>{s12.columns.previous}</Text>
            {thumb(prev)}
          </View>
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Text style={[typography.label, { color: colors.ink2 }]}>{s12.columns.current}</Text>
            {thumb(cur)}
          </View>
        </View>
      </Card>
      {rows.map((r) => {
        const p = r.previous;
        const c = r.current;
        return (
          <Card key={r.ruleId}>
            <Text style={[typography.subheading, { color: colors.ink }]}>{ruleTitle(r.ruleId)}</Text>
            <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
              <View style={{ flex: 1, gap: spacing.xs }}>
                <Meta>{s12.columns.previous}</Meta>
                {p ? <VerdictBadge level={displayLevel(p.level, tierP)} small /> : <Meta>—</Meta>}
                <Text style={[typography.label, { color: colors.ink }]}>{p ? valueText(r.metric, p.value) : '—'}</Text>
              </View>
              <Text style={[typography.value, { color: colors.ink2 }]} accessibilityLabel={s12.columns.change}>
                {r.arrow ? ARROW[r.arrow] : '—'}
              </Text>
              <View style={{ flex: 1, gap: spacing.xs }}>
                <Meta>{s12.columns.current}</Meta>
                {c ? <VerdictBadge level={displayLevel(c.level, tierC)} small /> : <Meta>—</Meta>}
                <Text style={[typography.label, { color: colors.ink }]}>{c ? valueText(r.metric, c.value) : '—'}</Text>
              </View>
            </View>
            {r.change ? <Meta>{`${s12.columns.verdict}：${s12[r.change]}`}</Meta> : null}
          </Card>
        );
      })}
    </View>
  );
}
