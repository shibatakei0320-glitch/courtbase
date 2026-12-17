/** 「解析する」タブ：撮り方を見る／動画を選ぶ */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { RallyRow } from '@/components/analysisList';

import { Body, Button, Card, H2, Meta, Notice, Screen } from '@/components/ui';
import { disclaimers, rally, s02, s03, s06 } from '@/copy/ja';
import { RallyTrialNote } from '@/components/rallyGate';
import { rallyAvailable } from '@/lib/features';
import { useApp } from '@/state/app';
import { listRallies, type RallyMeta } from '@/storage/rally';

export default function Analyze() {
  const app = useApp();
  const { role, dataVersion } = app;
  const rallyOn = rallyAvailable(role);
  // スタッフはホームの一覧が無いので、ラリー分析の記録はここに並べる（試験中はスタッフだけ）
  const [rallies, setRallies] = useState<RallyMeta[]>([]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      if (rallyOn && role === 'staff') void listRallies().then((r) => alive && setRallies(r));
      return () => {
        alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rallyOn, role, dataVersion]),
  );
  return (
    <Screen>
      <Card>
        <H2>{s03.title}</H2>
        <Body>{s03.lead}</Body>
        <Button kind="secondary" title={s02.empty.guide} onPress={() => router.push('/guide')} />
      </Card>
      <Button title={s03.pickVideo} onPress={() => router.push('/new/import')} />
      {/* ラリー分析は試験中（コーチ・スタッフだけ。lib/features.ts） */}
      {rallyOn ? (
        <Card>
          <H2>{rally.entry.rally.title}</H2>
          <Body>{rally.entry.rally.body}</Body>
          <Meta>{rally.entry.rally.fits}</Meta>
          <RallyTrialNote />
          <Button kind="secondary" title={rally.s20.title} onPress={() => router.push('/rally/guide')} />
          <Button title={rally.s20.pickVideo} onPress={() => router.push('/rally/import')} />
        </Card>
      ) : null}
      {rallyOn && role === 'staff' && rallies.length ? (
        <>
          <H2>{rally.records}</H2>
          {rallies.map((m) => (
            <RallyRow key={m.id} meta={m} showDaysLeft onDeleted={() => app.bumpData()} />
          ))}
        </>
      ) : null}
      <Notice>{s06.offlineNote}</Notice>
      {role === 'staff' ? <Notice tone="warn">{s02.coach.photoReminder}</Notice> : null}
      <Notice>{disclaimers.summary}</Notice>
    </Screen>
  );
}
