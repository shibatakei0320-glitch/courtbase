/** S09 運動連鎖の効率：タイミング図・速さの受け渡し（×比は同じ動画の中での相対的な比）・各項目 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { defaultRules } from '@/analysis/defaultRules';
import type { ChainSegmentId, RuleJudgement } from '@/analysis/types';
import { ChainChart, SpeedHandoff } from '@/components/chain';
import { RuleCard } from '@/components/result';
import { Body, Button, Card, H2, Loading, Meta, Notice, Screen, styles as ui, VerdictBadge } from '@/components/ui';
import { disclaimers, fmt, s07, s09, segmentHelp, segmentLabel, unknownReasonText } from '@/copy/ja';
import { chainChartModel, SEGMENT_COPY_KEY, speedRows } from '@/lib/chain';
import { confidenceTier, countLevels, isJuniorSubject } from '@/lib/present';
import { useApp } from '@/state/app';
import { WriteBlockedNote } from '@/components/writeBlock';
import { useRecord } from '@/state/useRecord';
import { colors, typography } from '@/theme';

export default function Efficiency() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { record, loading } = useRecord(id);
  const { role, writeBlock, isMinor } = useApp();
  if (loading || !record) return <Loading />;
  const { result, track } = record;
  const tier = confidenceTier(result);
  const model = chainChartModel(result, track);
  const rows = speedRows(result);
  const counts = countLevels(result.efficiency, tier);
  const goFrame = (frame: number) => router.push({ pathname: '/result/[id]/viewer', params: { id, frame: String(frame) } });
  const onScene = (j: RuleJudgement) => goFrame(j.frame ?? result.phases.impactFrame);
  const seg = (k: ChainSegmentId) => segmentLabel[SEGMENT_COPY_KEY[k]];
  return (
    <>
      <Stack.Screen options={{ title: s09.title }} />
      <Screen
        footer={
          <>
            <Button kind="secondary" title={s07.buttons.viewer} onPress={() => goFrame(result.phases.impactFrame)} />
            {writeBlock ? (
              <WriteBlockedNote block={writeBlock} action="share" />
            ) : (
              <Button
                title={role === 'staff' ? s07.buttons.shareCoach : s07.buttons.share}
                onPress={() => router.push({ pathname: '/result/[id]/share', params: { id } })}
              />
            )}
          </>
        }
      >
        <Body>{s09.lead}</Body>
        <View style={ui.wrap}>
          {(['alert', 'caution', 'reference', 'ok', 'unknown'] as const).map((l) =>
            counts[l] ? <VerdictBadge key={l} level={l} count={counts[l]} small /> : null,
          )}
        </View>
        <Card>
          <H2>{s09.sequenceHeading}</H2>
          {model ? (
            <>
              <Meta>{s09.sequenceHelp}</Meta>
              <ChainChart model={model} onPeak={goFrame} />
              {model.swaps.map(([a, b]) => (
                <Text key={`${a}-${b}`} style={[typography.subheading, { color: colors.ink }]}>
                  {fmt(s09.swapped, { a: seg(a), b: seg(b) })}
                </Text>
              ))}
              <Meta>{s09.tapPeak}</Meta>
              <Meta>{segmentHelp}</Meta>
            </>
          ) : (
            <Notice tone="warn">
              {result.chain.status === 'unknown' && result.chain.reason && result.chain.reason !== 'low_fps'
                ? unknownReasonText[result.chain.reason]
                : s09.lowFps}
            </Notice>
          )}
        </Card>
        <Card>
          <H2>{s09.speedHeading}</H2>
          <Meta>{s09.speedHelp}</Meta>
          <SpeedHandoff rows={rows} />
          <Notice>{s09.ratioNote}</Notice>
          <Meta>{s09.ratioHelp}</Meta>
        </Card>
        {result.efficiency.map((j) => (
          <RuleCard
            key={j.ruleId}
            j={j}
            result={result}
            rules={defaultRules}
            tier={tier}
            isCoach={role === 'staff'}
            isJunior={isJuniorSubject(record.subject, role, isMinor)}
            onScene={onScene}
          />
        ))}
        <Meta>{s09.relativeNote}</Meta>
        <Meta>{disclaimers.efficiencyRelative}</Meta>
      </Screen>
    </>
  );
}
