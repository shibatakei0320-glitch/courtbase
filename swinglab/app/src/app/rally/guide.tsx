/**
 * S20 ラリーの撮影ガイド。ラリー分析の初回に1回は表示する（スキップ可）。
 * S22・S23 の撮り直し案内から ?focus=<チェック項目の key> で開くと、その項目を強調して先頭に出す。
 */
import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { notify } from '@/components/confirm';
import { Body, Button, Card, H2, Meta, Notice, Screen } from '@/components/ui';
import { rally } from '@/copy/ja';
import { useApp } from '@/state/app';
import { colors, radius, spacing, typography } from '@/theme';
import { RallyGate } from '@/components/rallyGate';

const c = rally.s20;

export default function RallyGuide() {
  return (
    <RallyGate>
      <RallyGuideScreen />
    </RallyGate>
  );
}

function RallyGuideScreen() {
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const { updateSettings } = useApp();
  const seen = () => updateSettings({ rallyGuideSeen: true });

  const openCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return notify(c.noCamera);
      const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoQuality: ImagePicker.UIImagePickerControllerQualityType.High });
      if (r.canceled || !r.assets[0]) return;
      const a = r.assets[0];
      await seen();
      router.replace({ pathname: '/rally/import', params: { uri: a.uri, duration: String((a.duration ?? 0) / 1000), w: String(a.width), h: String(a.height) } });
    } catch {
      notify(c.noCamera);
    }
  };

  const items = [...c.checklist].sort((a, b) => Number(b.key === focus) - Number(a.key === focus));

  return (
    <>
      <Stack.Screen options={{ title: c.title }} />
      <Screen
        footer={
          <View style={{ flex: 1, gap: spacing.sm }}>
            <Button
              title={c.pickVideo}
              onPress={async () => {
                await seen();
                router.replace('/rally/import');
              }}
            />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Button kind="secondary" title={c.openCamera} onPress={openCamera} />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  kind="secondary"
                  title={c.dontShowAgain}
                  onPress={async () => {
                    await seen();
                    router.replace('/rally/import');
                  }}
                />
              </View>
            </View>
          </View>
        }
      >
        <Body>{c.lead}</Body>
        <Card>
          <H2>{c.placeHeading}</H2>
          <PlacementDiagram />
          <Body>{c.place}</Body>
        </Card>
        <Card>
          <H2>{c.checklistHeading}</H2>
          {items.map((it) => (
            <View
              key={it.key}
              style={[
                { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', padding: spacing.xs, borderRadius: radius.md },
                it.key === focus && { backgroundColor: colors.primaryTint, borderWidth: 2, borderColor: colors.primary },
              ]}
            >
              <Text style={[typography.subheading, { color: colors.primary, width: 22 }]}>✓</Text>
              <Text style={[typography.body, { color: colors.ink, flex: 1 }]}>{it.text}</Text>
            </View>
          ))}
          <Notice tone="warn">{c.dontTouch}</Notice>
        </Card>
        <Card>
          <H2>{c.goodExample}</H2>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Example good label={c.goodExample} kind="good" />
            <Example label={c.badExamples.cut} kind="cut" />
            <Example label={c.badExamples.onlyNear} kind="onlyNear" />
            <Example label={c.badExamples.side} kind="side" />
            <Example label={c.badExamples.handheld} kind="handheld" />
            <Example label={c.badExamples.tilted} kind="tilted" />
          </View>
        </Card>
        <Card>
          <H2>{c.fpsSettingHeading}</H2>
          <Body>{c.fpsWhy}</Body>
          <Meta>{c.fpsSetting.iphone}</Meta>
          <Meta>{c.fpsSetting.android}</Meta>
        </Card>
        <Card>
          <H2>{c.canHeading}</H2>
          {c.can.map((t) => (
            <Body key={t}>・{t}</Body>
          ))}
          <H2>{c.cannotHeading}</H2>
          {c.cannot.map((t) => (
            <Body key={t}>・{t}</Body>
          ))}
        </Card>
        <Notice>{c.otherPeople}</Notice>
        <Notice>{c.safe}</Notice>
      </Screen>
    </>
  );
}

/** 横から見た置き場所：ベースラインの後ろ・高い位置・固定 */
function PlacementDiagram() {
  const ink = colors.primary;
  return (
    <Svg width="100%" height={120} viewBox="0 0 320 120">
      <Line x1={10} y1={100} x2={310} y2={100} stroke={colors.ink2} strokeWidth={2} />
      <Rect x={150} y={78} width={4} height={22} fill={colors.ink2} />
      <Line x1={30} y1={100} x2={30} y2={22} stroke={colors.ink2} strokeWidth={3} />
      <Rect x={22} y={18} width={18} height={12} rx={2} fill={ink} />
      <Path d="M40 24 L300 96" stroke={ink} strokeWidth={1.5} strokeDasharray="5 4" />
      <Path d="M40 26 L60 98" stroke={ink} strokeWidth={1.5} strokeDasharray="5 4" />
      <Circle cx={80} cy={88} r={5} fill={colors.ink2} />
      <Circle cx={250} cy={88} r={5} fill={colors.ink2} />
      <SvgText x={44} y={16} fontSize={12} fill={ink} fontWeight="700">
        2m以上
      </SvgText>
      <SvgText x={60} y={116} fontSize={11} fill={colors.ink2}>
        ベースラインの後ろ
      </SvgText>
      <SvgText x={136} y={72} fontSize={11} fill={colors.ink2}>
        ネット
      </SvgText>
    </Svg>
  );
}

/** 良い例（紺の枠・○）／悪い例（点線の枠・×）。赤は使わない（design-system 8.8） */
function Example({ label, kind, good }: { label: string; kind: 'good' | 'cut' | 'onlyNear' | 'side' | 'handheld' | 'tilted'; good?: boolean }) {
  const ink = colors.primary;
  const court = (() => {
    switch (kind) {
      case 'cut':
        return 'M30 18 L80 18 L118 76 L-8 76 Z';
      case 'onlyNear':
        return 'M10 6 L100 6 L118 76 L-8 76 Z';
      case 'side':
        return 'M4 40 L106 30 L106 56 L4 66 Z';
      default:
        return 'M38 14 L72 14 L100 70 L10 70 Z';
    }
  })();
  return (
    <View
      style={{
        width: 98,
        gap: 4,
        padding: 6,
        borderRadius: radius.md,
        borderWidth: 2,
        borderStyle: good ? 'solid' : 'dashed',
        borderColor: good ? ink : colors.ink2,
      }}
    >
      <Svg width={84} height={56} viewBox="0 0 110 80" style={kind === 'tilted' ? { transform: [{ rotate: '-8deg' }] } : undefined}>
        <Rect x={0} y={0} width={110} height={80} fill={colors.surfaceSunken} />
        <Path d={court} fill="none" stroke={ink} strokeWidth={3} />
        {kind !== 'side' ? <Line x1={kind === 'onlyNear' ? 4 : 24} y1={kind === 'onlyNear' ? 30 : 36} x2={kind === 'onlyNear' ? 106 : 86} y2={kind === 'onlyNear' ? 30 : 36} stroke={ink} strokeWidth={3} /> : null}
        {kind === 'handheld' ? <Path d="M70 80 Q80 56 100 60 L110 80 Z" fill={colors.ink2} /> : null}
      </Svg>
      <Text style={[typography.caption, { color: colors.ink }]}>
        {good ? '○ ' : '× '}
        {label}
      </Text>
    </View>
  );
}
