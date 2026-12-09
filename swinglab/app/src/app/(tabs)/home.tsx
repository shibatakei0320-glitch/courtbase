/** S02 ホーム（会員・保護者・ログインなし）：解析の一覧（端末内）、プロフィール切替、＋新しく解析 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { AnalysisRow } from '@/components/analysisList';
import { Body, Button, Card, Chip, H2, Meta, Notice, Screen, styles as ui } from '@/components/ui';
import { fmt, common, juniorSelf, s02 } from '@/copy/ja';
import { listForProfile, subjectKey } from '@/lib/compare';
import { validProfile } from '@/lib/permissions';
import { flushOutbox } from '@/state/outbox';
import { useApp } from '@/state/app';
import { listAnalyses } from '@/storage/analyses';
import type { AnalysisMeta } from '@/storage/types';

export default function Home() {
  const app = useApp();
  const { me, isGuardian, dataVersion } = app;
  const [list, setList] = useState<AnalysisMeta[]>([]);
  const [profile, setProfile] = useState<string>('all');
  const [loaded, setLoaded] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      listAnalyses().then((l) => {
        if (!alive) return;
        setList(l);
        setLoaded(true);
      });
      void flushOutbox(app);
      return () => {
        alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dataVersion]),
  );

  const profiles = [
    { key: 'all', label: s02.filterAll },
    { key: 'self', label: s02.profileSelf },
    ...(me?.children ?? []).map((c) => ({ key: subjectKey({ kind: 'child', memberId: c.id, name: c.name }), label: fmt(common.childSuffix, { name: c.name }) })),
  ];
  // 18歳になった子は children から外れる（CEO 決定 S8）。選んでいた子が消えたら「すべて」に戻す
  const current = validProfile(profile, profiles.map((p) => p.key));
  const shown = listForProfile(list, current);

  return (
    <Screen
      footer={<Button title={s02.newAnalysis} onPress={() => router.push(app.settings.guideSeen ? '/new/import' : '/guide')} />}
    >
      {app.readOnly ? <Notice>{juniorSelf.viewOnly}</Notice> : null}
      {isGuardian ? (
        <View style={{ gap: 6 }}>
          <Meta>{s02.profileSwitch}</Meta>
          <View style={ui.wrap}>
            {profiles.map((p) => (
              <Chip key={p.key} label={p.label} selected={current === p.key} onPress={() => setProfile(p.key)} />
            ))}
          </View>
        </View>
      ) : null}
      {loaded && shown.length === 0 ? (
        <Card>
          <H2>{s02.empty.title}</H2>
          <Body>{s02.empty.body}</Body>
          <View style={ui.wrap}>
            <Button kind="secondary" title={s02.empty.guide} onPress={() => router.push('/guide')} />
            <Button title={s02.empty.pick} onPress={() => router.push('/new/import')} />
          </View>
        </Card>
      ) : null}
      {shown.map((m) => (
        <AnalysisRow key={m.id} meta={m} onDeleted={() => app.bumpData()} />
      ))}
    </Screen>
  );
}
