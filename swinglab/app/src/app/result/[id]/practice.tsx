/** S11 練習のポイント：最大3つ（要確認→注意、怪我→効率）。文は rules.json に対応する定型文だけ。 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { defaultRules } from '@/analysis/defaultRules';
import type { ShareComment } from '@/api/types';
import { Body, Button, Card, Loading, Meta, Notice, Screen, VerdictBadge } from '@/components/ui';
import { common, fmt, rules as ruleCopy, s07, s11 } from '@/copy/ja';
import { formatClock } from '@/lib/format';
import { confidenceTier, displayLevel, isJuniorSubject, judgementText, juniorNoteFor, priorityItems, ruleTitle } from '@/lib/present';
import { useApp } from '@/state/app';
import { WriteBlockedNote } from '@/components/writeBlock';
import { useRecord } from '@/state/useRecord';
import { colors, radius, spacing, typography } from '@/theme';

export default function Practice() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { record, loading } = useRecord(id);
  const { role, api, token, writeBlock, isMinor } = useApp();
  const [coachComments, setCoachComments] = useState<ShareComment[]>([]);
  const shareId = record?.shares.find((s) => !s.revoked)?.id;

  useEffect(() => {
    if (!shareId || !token) return;
    let alive = true;
    api
      .getShare(shareId)
      .then((r) => alive && setCoachComments(r.comments.filter((c) => c.author?.kind === 'staff' && !c.deleted && !!c.body)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [api, shareId, token]);

  if (loading || !record) return <Loading />;
  const { result } = record;
  const tier = confidenceTier(result);
  const items = priorityItems(result);
  const junior = isJuniorSubject(record.subject, role, isMinor);

  return (
    <>
      <Stack.Screen options={{ title: s11.title }} />
      <Screen
        footer={
          writeBlock ? (
            <WriteBlockedNote block={writeBlock} action="share" />
          ) : (
            <Button
              title={role === 'staff' ? s07.buttons.shareCoach : s11.withCoach}
              onPress={() => router.push({ pathname: '/result/[id]/share', params: { id } })}
            />
          )
        }
      >
        <Body>{s11.lead}</Body>
        {tier === 'low' ? <Notice tone="warn">{s11.lowConfidence}</Notice> : null}
        {tier !== 'low' && items.length === 0 ? (
          <Card>
            <Body>{s11.empty}</Body>
          </Card>
        ) : null}
        {items.map((j, i) => {
          const copy = ruleCopy[j.ruleId];
          const jn = juniorNoteFor(j.ruleId, junior);
          return (
            <Card key={j.ruleId}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
                <Text style={[typography.heading, { color: colors.ink, flex: 1 }]}>
                  {i + 1}. {ruleTitle(j.ruleId)}
                </Text>
                <VerdictBadge level={displayLevel(j, tier)} small />
              </View>
              <Text style={[typography.label, { color: colors.ink2 }]}>{s11.whatHappens}</Text>
              <Body>{judgementText(j, result.conditions, defaultRules)}</Body>
              {copy ? (
                <>
                  <Text style={[typography.label, { color: colors.ink2 }]}>{s11.why}</Text>
                  <Body>{copy.whyItMatters}</Body>
                  <Text style={[typography.label, { color: colors.ink2 }]}>{s11.focus}</Text>
                  {copy.tryThis.map((t) => (
                    <Body key={t}>・{t}</Body>
                  ))}
                </>
              ) : null}
              {jn ? (
                <View style={{ backgroundColor: '#FFF1D2', borderRadius: radius.md, padding: spacing.md }}>
                  <Body>{jn}</Body>
                </View>
              ) : null}
              {j.t != null ? (
                <Button
                  kind="link"
                  title={`${s11.scene}：${fmt(common.seeSceneAt, { time: formatClock(j.t) })}`}
                  onPress={() => router.push({ pathname: '/result/[id]/viewer', params: { id, frame: String(j.frame) } })}
                />
              ) : null}
            </Card>
          );
        })}
        {coachComments.length ? (
          <Card>
            <Text style={[typography.heading, { color: colors.coach }]}>{s11.coachComment}</Text>
            {coachComments.map((c) => (
              <View key={c.id} style={{ backgroundColor: colors.coachTint, borderRadius: radius.md, padding: spacing.md }}>
                <Meta>{c.author?.name ?? ''}</Meta>
                <Body>{c.body}</Body>
              </View>
            ))}
          </Card>
        ) : null}
        <Meta>{s11.notDiagnosis}</Meta>
      </Screen>
    </>
  );
}
