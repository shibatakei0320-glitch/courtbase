/** S02 コーチタブ：このスマホで解析した会員の一覧（30日で自動削除・残り日数つき） */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { AnalysisRow } from '@/components/analysisList';
import { Body, Card, H2, Notice, Screen } from '@/components/ui';
import { s02 } from '@/copy/ja';
import { listForProfile } from '@/lib/compare';
import { useApp } from '@/state/app';
import { listAnalyses } from '@/storage/analyses';
import type { AnalysisMeta } from '@/storage/types';

export default function Members() {
  const { bumpData } = useApp();
  const [list, setList] = useState<AnalysisMeta[]>([]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      listAnalyses().then((l) => alive && setList(l));
      return () => {
        alive = false;
      };
    }, []),
  );
  const shown = listForProfile(list, 'all');
  return (
    <Screen>
      <H2>{s02.coach.localHeading}</H2>
      <Notice tone="warn">{s02.coach.localNote}</Notice>
      <Notice>{s02.coach.photoReminder}</Notice>
      {shown.length === 0 ? (
        <Card>
          <Body>{s02.empty.title}</Body>
        </Card>
      ) : null}
      {shown.map((m) => (
        <AnalysisRow key={m.id} meta={m} showDaysLeft={m.subject.kind === 'member'} onDeleted={() => {
            bumpData();
            void listAnalyses().then(setList);
          }} />
      ))}
    </Screen>
  );
}
