/** 「＋新しく解析」の2択（rally-spec §2.1）：スイング解析／ラリー分析。撮り方がまったく違うため、利用者が選ぶ。 */
import { Redirect, router, Stack } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { Screen } from '@/components/ui';
import { rally } from '@/copy/ja';
import { rallyAvailable } from '@/lib/features';
import { useApp } from '@/state/app';
import { colors, radius, spacing, typography } from '@/theme';

export default function Choose() {
  const { settings, role } = useApp();
  const swing = () => router.replace(settings.guideSeen ? '/new/import' : '/guide');
  // ラリー分析は試験中（コーチ・スタッフだけ。lib/features.ts）：会員・保護者・ログインなしは2択を出さずスイング解析へ
  if (!rallyAvailable(role)) return <Redirect href={settings.guideSeen ? '/new/import' : '/guide'} />;
  const rallyGo = () => router.replace(settings.rallyGuideSeen ? '/rally/import' : '/rally/guide');
  return (
    <>
      <Stack.Screen options={{ title: rally.entry.heading }} />
      <Screen>
        <Option title={rally.entry.swing.title} body={rally.entry.swing.body} fits={rally.entry.swing.fits} pic={<SwingPic />} onPress={swing} />
        <Option title={rally.entry.rally.title} body={rally.entry.rally.body} fits={rally.entry.rally.fits} pic={<RallyPic />} onPress={rallyGo} />
      </Screen>
    </>
  );
}

function Option({ title, body, fits, pic, onPress }: { title: string; body: string; fits: string; pic: React.ReactNode; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: spacing.md,
        padding: spacing.lg,
        borderRadius: radius.lg,
        borderWidth: 1.5,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ width: 84, height: 84, borderRadius: radius.md, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' }}>{pic}</View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[typography.heading, { color: colors.ink }]}>{title}</Text>
        <Text style={[typography.body, { color: colors.ink }]}>{body}</Text>
        <Text style={[typography.meta, { color: colors.ink2 }]}>{fits}</Text>
      </View>
    </Pressable>
  );
}

/** 真横から全身 */
function SwingPic() {
  const c = colors.primary;
  return (
    <Svg width={64} height={64} viewBox="0 0 64 64">
      <Circle cx={32} cy={12} r={6} fill="none" stroke={c} strokeWidth={3} />
      <Line x1={32} y1={18} x2={30} y2={38} stroke={c} strokeWidth={3} />
      <Line x1={31} y1={24} x2={46} y2={18} stroke={c} strokeWidth={3} />
      <Line x1={31} y1={24} x2={20} y2={32} stroke={c} strokeWidth={3} />
      <Line x1={30} y1={38} x2={22} y2={56} stroke={c} strokeWidth={3} />
      <Line x1={30} y1={38} x2={40} y2={56} stroke={c} strokeWidth={3} />
      <Line x1={46} y1={18} x2={54} y2={8} stroke={c} strokeWidth={3} />
    </Svg>
  );
}

/** コートの後ろの高い所からコート全体 */
function RallyPic() {
  const c = colors.primary;
  return (
    <Svg width={64} height={64} viewBox="0 0 64 64">
      <Path d="M20 14 L44 14 L58 54 L6 54 Z" fill="none" stroke={c} strokeWidth={2.5} />
      <Line x1={13} y1={34} x2={51} y2={34} stroke={c} strokeWidth={3} />
      <Line x1={32} y1={22} x2={32} y2={46} stroke={c} strokeWidth={2} />
      <Rect x={27} y={58} width={10} height={5} fill={c} />
    </Svg>
  );
}
