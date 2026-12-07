/** S08 怪我につながりやすい動き：部位マップ＋項目ごと（要確認→注意→問題なし→測れない）。論文の枠とアプリの目安の枠は別の箱。 */
import { router, Stack, useLocalSearchParams } from 'expo-router';

import { defaultRules } from '@/analysis/defaultRules';
import type { RuleJudgement } from '@/analysis/types';
import { BodyMap, RuleCard } from '@/components/result';
import { Body, Button, Card, Loading, Meta, Screen } from '@/components/ui';
import { disclaimers, handLabel, s07, s08, strokeLabel, viewLabel } from '@/copy/ja';
import { confidenceTier, isJuniorSubject, regionLevels } from '@/lib/present';
import { useApp } from '@/state/app';
import { WriteBlockedNote } from '@/components/writeBlock';
import { useRecord } from '@/state/useRecord';

export default function Injury() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { record, loading } = useRecord(id);
  const { role, writeBlock, isMinor } = useApp();
  if (loading || !record) return <Loading />;
  const { result } = record;
  const tier = confidenceTier(result);
  const list = result.injuryRisks;
  const isJunior = isJuniorSubject(record.subject, role, isMinor);
  const onScene = (j: RuleJudgement) =>
    router.push({ pathname: '/result/[id]/viewer', params: { id, frame: String(j.frame ?? result.phases.impactFrame) } });
  const c = result.conditions;
  return (
    <>
      <Stack.Screen options={{ title: s08.title }} />
      <Screen
        footer={
          writeBlock ? (
            <WriteBlockedNote block={writeBlock} action="share" />
          ) : (
            <Button
              title={role === 'staff' ? s07.buttons.shareCoach : s07.buttons.share}
              onPress={() => router.push({ pathname: '/result/[id]/share', params: { id } })}
            />
          )
        }
      >
        <Meta>
          {strokeLabel[c.stroke]}・{handLabel[c.hand]}・{viewLabel[c.view]}
        </Meta>
        <Body>{s08.lead}</Body>
        {list.length === 0 ? (
          <Card>
            <Body>{s08.empty}</Body>
          </Card>
        ) : (
          <Card>
            <BodyMap levels={regionLevels(list, tier)} hand={c.hand} />
          </Card>
        )}
        {list.map((j) => (
          <RuleCard
            key={j.ruleId}
            j={j}
            result={result}
            rules={defaultRules}
            tier={tier}
            isCoach={role === 'staff'}
            isJunior={isJunior}
            onScene={onScene}
          />
        ))}
        <Button kind="link" title={s08.toPractice} onPress={() => router.push({ pathname: '/result/[id]/practice', params: { id } })} />
        <Meta>{disclaimers.correlationNotCausation}</Meta>
        <Meta>{disclaimers.summary}</Meta>
      </Screen>
    </>
  );
}
