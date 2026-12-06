/**
 * 下部タブ（product-spec 3.3）。会員・保護者・ログインなし＝ホーム／解析する／やりとり／設定。コーチ＝受信／解析する／会員／設定。
 */
import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';

import { Icon, type IconName } from '@/components/icons';
import { tabs } from '@/copy/ja';
import { useApp } from '@/state/app';
import { colors } from '@/theme';

function icon(name: IconName) {
  return function TabIcon({ color }: { color: ColorValue | null | undefined }) {
    return <Icon name={name} color={String(color ?? '')} />;
  };
}

export default function TabsLayout() {
  const { role } = useApp();
  const coach = role === 'staff';
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontSize: 20, fontWeight: '700', color: colors.ink },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkMuted,
        tabBarLabelStyle: { fontSize: 13, fontWeight: '700' },
        tabBarStyle: { minHeight: 60, backgroundColor: colors.surface },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="inbox" options={{ title: tabs.coach.inbox, tabBarIcon: icon('inbox'), href: coach ? undefined : null }} />
      <Tabs.Screen name="home" options={{ title: tabs.member.home, tabBarIcon: icon('home'), href: coach ? null : undefined }} />
      <Tabs.Screen
        name="analyze"
        options={{ title: coach ? tabs.coach.analyze : tabs.member.analyze, tabBarIcon: icon('camera') }}
      />
      <Tabs.Screen name="threads" options={{ title: tabs.member.threads, tabBarIcon: icon('chat'), href: coach ? null : undefined }} />
      <Tabs.Screen name="members" options={{ title: tabs.coach.members, tabBarIcon: icon('person'), href: coach ? undefined : null }} />
      <Tabs.Screen name="settings" options={{ title: tabs.member.settings, tabBarIcon: icon('gear') }} />
    </Tabs>
  );
}
