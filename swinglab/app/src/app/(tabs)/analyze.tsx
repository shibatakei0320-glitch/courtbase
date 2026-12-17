/** 「解析する」タブ：撮り方を見る／動画を選ぶ */
import { router } from 'expo-router';

import { Body, Button, Card, H2, Meta, Notice, Screen } from '@/components/ui';
import { disclaimers, rally, s02, s03, s06 } from '@/copy/ja';
import { useApp } from '@/state/app';

export default function Analyze() {
  const { role } = useApp();
  return (
    <Screen>
      <Card>
        <H2>{s03.title}</H2>
        <Body>{s03.lead}</Body>
        <Button kind="secondary" title={s02.empty.guide} onPress={() => router.push('/guide')} />
      </Card>
      <Button title={s03.pickVideo} onPress={() => router.push('/new/import')} />
      <Card>
        <H2>{rally.entry.rally.title}</H2>
        <Body>{rally.entry.rally.body}</Body>
        <Meta>{rally.entry.rally.fits}</Meta>
        <Button kind="secondary" title={rally.s20.title} onPress={() => router.push('/rally/guide')} />
        <Button title={rally.s20.pickVideo} onPress={() => router.push('/rally/import')} />
      </Card>
      <Notice>{s06.offlineNote}</Notice>
      {role === 'staff' ? <Notice tone="warn">{s02.coach.photoReminder}</Notice> : null}
      <Notice>{disclaimers.summary}</Notice>
    </Screen>
  );
}
