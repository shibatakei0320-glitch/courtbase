/** 注意事項（診断ではない・2D推定の限界）・規約の要点・ライセンス */
import { Stack } from 'expo-router';
import { Text } from 'react-native';

import { Body, Card, Screen } from '@/components/ui';
import { consent, disclaimers, s16 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { colors, typography } from '@/theme';

export default function Legal() {
  const items = [
    disclaimers.notDiagnosis,
    disclaimers.seeDoctor,
    disclaimers.acuteNotCovered,
    disclaimers.thresholdsNotLiterature,
    disclaimers.estimate2d,
    disclaimers.correlationNotCausation,
    disclaimers.junior,
    disclaimers.efficiencyRelative,
    disclaimers.provisional,
  ];
  return (
    <>
      <Stack.Screen options={{ title: missing.legal.title }} />
      <Screen>
        <Card>
          {items.map((t) => (
            <Body key={t}>{t}</Body>
          ))}
        </Card>
        <Card>
          <Text style={[typography.heading, { color: colors.ink }]}>{consent.termsSummaryHeading}</Text>
          {consent.termsSummary.map((t) => (
            <Body key={t}>・{t}</Body>
          ))}
          <Body>{consent.minorNotice}</Body>
        </Card>
        <Card>
          <Text style={[typography.heading, { color: colors.ink }]}>{s16.other.licenses}</Text>
          {missing.licenses.map((t) => (
            <Body key={t}>{t}</Body>
          ))}
        </Card>
      </Screen>
    </>
  );
}
