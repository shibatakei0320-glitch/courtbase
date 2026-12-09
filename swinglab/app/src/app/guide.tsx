/** S03 撮影ガイド。方向ごとの測れる／測れない項目は rules.json の views から自動で作る。 */
import * as ImagePicker from 'expo-image-picker';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import type { Stroke, View as ViewDir } from '@/analysis/types';
import { defaultRules } from '@/analysis/defaultRules';
import { notify } from '@/components/confirm';
import { Body, Button, Card, CheckRow, H2, Meta, Screen, Segmented } from '@/components/ui';
import { s03, strokeShortLabel, viewDescription, viewLabel } from '@/copy/ja';
import { coverageItems, viewCoverage } from '@/lib/present';
import { useApp } from '@/state/app';
import { colors, spacing, typography } from '@/theme';

const STROKES: Stroke[] = ['serve', 'forehand', 'backhand_one', 'backhand_two'];
const VIEWS: ViewDir[] = ['side', 'back', 'front'];

export default function Guide() {
  const { settings, updateSettings } = useApp();
  const [stroke, setStroke] = useState<Stroke>(settings.lastConditions?.stroke ?? 'serve');
  const [dontShow, setDontShow] = useState(settings.guideDontShow);

  const proceed = async () => {
    await updateSettings({ guideSeen: true, guideDontShow: dontShow });
    router.replace('/new/import');
  };
  const openCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return notify(s03.noCamera);
      const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 30 });
      if (!r.canceled) {
        await updateSettings({ guideSeen: true, guideDontShow: dontShow });
        router.replace({ pathname: '/new/import', params: { uri: r.assets[0].uri, duration: String((r.assets[0].duration ?? 0) / 1000), w: String(r.assets[0].width), h: String(r.assets[0].height) } });
      }
    } catch {
      notify(s03.noCamera);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: s03.title }} />
      <Screen
        footer={
          <>
            <Button kind="secondary" title={s03.openCamera} onPress={openCamera} />
            <Button title={s03.pickVideo} onPress={proceed} />
          </>
        }
      >
        <Body>{s03.lead}</Body>
        <Segmented value={stroke} onChange={setStroke} options={STROKES.map((s) => ({ value: s, label: strokeShortLabel[s] }))} />
        <Card>
          <Text style={[typography.subheading, { color: colors.ink }]}>{s03.recommended[stroke]}</Text>
        </Card>
        {VIEWS.map((v) => {
          const cov = viewCoverage(defaultRules, stroke, v);
          const can = coverageItems(cov.measurable);
          const cannot = coverageItems(cov.unmeasurable).filter((x) => !can.includes(x));
          return (
            <Card key={v}>
              <H2>{viewLabel[v]}</H2>
              <Meta>{viewDescription[v]}</Meta>
              <Text style={[typography.label, { color: colors.ink }]}>{s03.canMeasure}</Text>
              <Body>{can.length ? can.map((x) => `・${x}`).join('\n') : '—'}</Body>
              {cannot.length ? (
                <>
                  <Text style={[typography.label, { color: colors.ink }]}>{s03.cannotMeasure}</Text>
                  <Body muted>{cannot.map((x) => `・${x}`).join('\n')}</Body>
                </>
              ) : null}
            </Card>
          );
        })}
        <Card>
          <H2>{s03.checklistHeading}</H2>
          {s03.checklist.map((c) => (
            <Body key={c.key}>✓ {c.text}</Body>
          ))}
        </Card>
        <Card>
          <H2>{s03.slowMoHeading}</H2>
          <Body>{s03.slowMo.iphone}</Body>
          <Body>{s03.slowMo.android}</Body>
        </Card>
        <View style={{ paddingHorizontal: spacing.xs }}>
          <CheckRow label={s03.dontShowAgain} value={dontShow} onChange={setDontShow} />
        </View>
      </Screen>
    </>
  );
}
