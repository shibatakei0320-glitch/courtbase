/** S07 結果サマリー：総合点なし・区分ごとの件数・優先3点・診断ではない注意書きを最上部に */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import Svg from 'react-native-svg';

import { Icon } from '@/components/icons';
import { ConditionChips, CountCard, PriorityList } from '@/components/result';
import { SkeletonLayer } from '@/components/skeleton';
import { Body, Button, Card, Loading, Meta, NavRow, Notice, Screen, styles as ui } from '@/components/ui';
import { bodyRegionLabel, common, confidenceDescription, disclaimers, fmt, lowConfidence, rally, s07 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { formatClock, formatMonthDay } from '@/lib/format';
import { categoryCounts, confidenceTier, hasPendingVerification, manyUnknown, priorityItems, showAllClear, sumCounts } from '@/lib/present';
import { useApp } from '@/state/app';
import { WriteBlockedNote } from '@/components/writeBlock';
import { useRecord } from '@/state/useRecord';
import { colors, radius, spacing, typography, verdict } from '@/theme';

export default function Summary() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { record, loading } = useRecord(id);
  const { role, writeBlock } = useApp();
  const [thumbW, setThumbW] = useState(0);

  if (loading) return <Loading />;
  if (!record) {
    return (
      <Screen>
        <Notice tone="warn">{missing.s07.notFound}</Notice>
      </Screen>
    );
  }
  const { result, track, conditions } = record;
  const tier = confidenceTier(result);
  const counts = categoryCounts(result);
  const prio = priorityItems(result);
  const unknownTotal = counts.injury.unknown + counts.efficiency.unknown;
  const hasAlert = counts.injury.alert + counts.efficiency.alert > 0;
  const goViewer = (frame?: number, extra: Record<string, string> = {}) =>
    router.push({ pathname: '/result/[id]/viewer', params: { id, ...(frame != null ? { frame: String(frame) } : {}), ...extra } });

  const subjectName = record.subject.kind === 'child' || record.subject.kind === 'member' ? fmt(common.childSuffix, { name: record.subject.name }) : '';
  const focus = prio[0] ?? null;
  const focusFrame = focus?.frame ?? result.phases.impactFrame;
  const aspect = track.width && track.height ? track.width / track.height : 9 / 16;
  const thumbH = 220;
  const sw = Math.min(thumbW, thumbH * aspect);

  return (
    <>
      <Stack.Screen options={{ title: s07.title, headerTitle: subjectName ? `${s07.title}　${subjectName}` : s07.title }} />
      <Screen
        footer={
          <>
            <Button kind="secondary" title={s07.buttons.viewer} icon={<Icon name="film" color={colors.primary} />} onPress={() => goViewer()} />
            {writeBlock ? (
              <WriteBlockedNote block={writeBlock} action="share" />
            ) : (
              <Button
                title={role === 'staff' ? s07.buttons.shareCoach : s07.buttons.share}
                icon={<Icon name="share" color={colors.inkInverse} />}
                onPress={() => router.push({ pathname: '/result/[id]/share', params: { id } })}
              />
            )}
          </>
        }
      >
        <ConditionChips conditions={conditions} date={record.recordedAt} tier={tier} />
        {record.fromRally ? (
          <NavRow
            title={fmt(rally.toSwing.fromRally, { date: formatMonthDay(record.fromRally.recordedAt), n: record.fromRally.playerShotNo })}
            sub={rally.toSwing.backToRally}
            onPress={() => router.push({ pathname: '/rally/[id]', params: { id: record.fromRally!.rallyId, seq: String(record.fromRally!.shotSeq) } })}
          />
        ) : null}
        <Notice>{disclaimers.summary}</Notice>
        {tier === 'low' ? (
          <Notice tone="warn">
            {lowConfidence.lowBanner}
            {'\n'}
            {lowConfidence.lowAction}
          </Notice>
        ) : tier === 'medium' ? (
          <Meta>{confidenceDescription.medium}</Meta>
        ) : null}
        {manyUnknown(result) ? (
          <Card>
            <Body>{s07.manyUnknown}</Body>
            <Button kind="link" title={s07.manyUnknownAction} onPress={() => router.push('/guide')} />
          </Card>
        ) : null}
        <View style={[ui.wrap, { gap: spacing.md }]}>
          <CountCard category="injury" counts={counts.injury} onPress={() => router.push({ pathname: '/result/[id]/injury', params: { id } })} />
          <CountCard category="efficiency" counts={counts.efficiency} onPress={() => router.push({ pathname: '/result/[id]/efficiency', params: { id } })} />
        </View>
        {counts.injury.reference + counts.efficiency.reference > 0 ? (
          <>
            <Meta>{fmt(s07.referenceCount, { count: counts.injury.reference + counts.efficiency.reference })}</Meta>
            <Meta>{s07.referenceHelp}</Meta>
          </>
        ) : null}
        {hasPendingVerification(result) ? <Meta>{s07.pendingNote}</Meta> : null}
        {showAllClear(sumCounts(counts.injury, counts.efficiency), tier) ? (
          <Card>
            <Body>{fmt(s07.allClear, { unknown: unknownTotal })}</Body>
          </Card>
        ) : null}
        {prio.length ? (
          <>
            <PriorityList items={prio} tier={tier} heading={s07.priorityHeading} onScene={(j) => goViewer(j.frame)} />
            {hasAlert ? <Meta>{s07.alertNext}</Meta> : null}
          </>
        ) : null}
        <View style={[ui.wrap, { gap: spacing.md }]}>
          <View style={{ flexBasis: '47%', flexGrow: 1 }}>
            <NavRow title={s07.buttons.injury} onPress={() => router.push({ pathname: '/result/[id]/injury', params: { id } })} />
          </View>
          <View style={{ flexBasis: '47%', flexGrow: 1 }}>
            <NavRow title={s07.buttons.efficiency} onPress={() => router.push({ pathname: '/result/[id]/efficiency', params: { id } })} />
          </View>
          <View style={{ flexBasis: '47%', flexGrow: 1 }}>
            <NavRow title={s07.buttons.practice} onPress={() => router.push({ pathname: '/result/[id]/practice', params: { id } })} />
          </View>
          <View style={{ flexBasis: '47%', flexGrow: 1 }}>
            <NavRow title={s07.buttons.compare} onPress={() => router.push({ pathname: '/result/[id]/compare', params: { id } })} />
          </View>
        </View>
        <View
          onLayout={(e) => setThumbW(e.nativeEvent.layout.width)}
          style={{ height: thumbH, borderRadius: radius.lg, backgroundColor: '#2E5A6B', overflow: 'hidden', alignItems: 'center' }}
        >
          {thumbW > 0 ? (
            <Svg width={sw} height={thumbH}>
              <SkeletonLayer
                frame={track.frames[focusFrame]}
                hand={conditions.hand}
                width={sw}
                height={thumbH}
              />
            </Svg>
          ) : null}
          {focus ? (
            <View style={{ position: 'absolute', left: spacing.md, top: spacing.md }}>
              <View style={{ backgroundColor: tier === 'low' ? verdict.caution.border : verdict[focus.level === 'alert' ? 'alert' : 'caution'].color, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: 4, borderWidth: 2, borderColor: '#FFF' }}>
                <Text style={[typography.label, { color: '#FFFFFF' }]}>! {bodyRegionLabel[focus.bodyRegion]}</Text>
              </View>
            </View>
          ) : null}
          <View style={{ position: 'absolute', left: spacing.md, bottom: spacing.md, backgroundColor: 'rgba(0,0,0,0.85)', borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: 4 }}>
            <Text style={[typography.label, { color: '#FFFFFF', fontVariant: ['tabular-nums'] }]}>{formatClock(track.frames[focusFrame]?.t ?? 0)}</Text>
          </View>
        </View>
        <Meta>{disclaimers.estimate2d}</Meta>
        <Button kind="link" title={`${s07.buttons.fixImpact}${result.phases.impactSource === 'manual' ? `（${common.manualFixed}）` : ''}`} onPress={() => goViewer(result.phases.impactFrame, { fix: '1' })} />
      </Screen>
    </>
  );
}
