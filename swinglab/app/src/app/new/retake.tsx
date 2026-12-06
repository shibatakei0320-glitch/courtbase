/** 結果を出せなかったとき（信頼度不足・人が見つからない）：理由と撮り直し案内（product-spec §6） */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';

import type { ConfidenceNote } from '@/analysis/types';
import { Body, Button, Card, Screen } from '@/components/ui';
import { confidenceNoteText, lowConfidence, retake } from '@/copy/ja';
import { retakeReasons } from '@/lib/trim';
import { colors, typography } from '@/theme';

export default function Retake() {
  const { code, notes } = useLocalSearchParams<{ code?: string; notes?: string }>();
  const noteList = (notes ? String(notes).split(',') : []).filter(Boolean) as ConfidenceNote[];
  const reasons = retakeReasons({
    errorCode: code ? String(code) : undefined,
    result: { confidence: { notes: noteList } as never },
  });
  return (
    <>
      <Stack.Screen options={{ title: lowConfidence.noResultTitle }} />
      <Screen
        footer={
          <>
            <Button kind="secondary" title={lowConfidence.reselect} onPress={() => router.replace('/new/import')} />
            <Button title={lowConfidence.retakeGuide} onPress={() => router.replace('/guide')} />
          </>
        }
      >
        <Body>{lowConfidence.noResultBody}</Body>
        {reasons.map((k) => (
          <Card key={k}>
            <Text style={[typography.heading, { color: colors.ink }]}>{retake[k].title}</Text>
            <Body>{retake[k].body.replace('{view}', '')}</Body>
          </Card>
        ))}
        {noteList
          .filter((n) => confidenceNoteText[n])
          .map((n) => (
            <Body key={n} muted>
              {confidenceNoteText[n]}
            </Body>
          ))}
      </Screen>
    </>
  );
}
