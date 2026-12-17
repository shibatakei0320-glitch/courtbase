/**
 * ラリー分析の画面の入口の確かめ（lib/features.ts）。試験中（コーチ・スタッフだけ）に、会員・保護者・ジュニア・
 * ログインなしで rally/* の画面が開かれたとき（古い通知・リンクなど）は、中身を出さずに準備中の案内を出す。
 */
import { router, Stack } from 'expo-router';
import type { ReactNode } from 'react';

import { Body, Button, Card, H2, Loading, Notice, Screen } from '@/components/ui';
import { common, rally as copy } from '@/copy/ja';
import { rallyAvailable, rallyIsTrial } from '@/lib/features';
import { useApp } from '@/state/app';

export function RallyGate({ children }: { children: ReactNode }) {
  const { ready, role } = useApp();
  if (!ready) return <Loading />;
  if (rallyAvailable(role)) return <>{children}</>;
  return (
    <>
      <Stack.Screen options={{ title: copy.name }} />
      <Screen>
        <Card>
          <H2>{copy.trial.locked.title}</H2>
          <Body>{copy.trial.locked.body}</Body>
          <Button kind="secondary" title={common.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </Card>
      </Screen>
    </>
  );
}

/** 試験中の札（スタッフの画面の上に出す）。会員に開けた後は出さない */
export function RallyTrialNote() {
  if (!rallyIsTrial()) return null;
  return <Notice tone="warn">{`${copy.trial.tag}：${copy.trial.note}`}</Notice>;
}
