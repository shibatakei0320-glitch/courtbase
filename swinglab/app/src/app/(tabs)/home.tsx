/** S02 ホーム（会員・保護者・ログインなし）：解析の一覧（端末内）、プロフィール切替、＋新しく解析 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { AnalysisRow, RallyRow } from '@/components/analysisList';
import { Body, Button, Card, Chip, H2, Meta, Notice, Screen, styles as ui } from '@/components/ui';
import { fmt, common, juniorSelf, rally, s02 } from '@/copy/ja';
import { listForProfile, subjectKey } from '@/lib/compare';
import { validProfile } from '@/lib/permissions';
import { flushOutbox } from '@/state/outbox';
import { useApp } from '@/state/app';
import { listAnalyses } from '@/storage/analyses';
import { rallyAvailable } from '@/lib/features';
import { listRallies, type RallyMeta } from '@/storage/rally';
import type { AnalysisMeta } from '@/storage/types';

export default function Home() {
  const app = useApp();
  const { me, isGuardian, dataVersion, role, settings } = app;
  // ラリー分析は試験中（コーチ・スタッフだけ。lib/features.ts）。会員・保護者・ログインなしには入口も一覧も出さない
  const rallyOn = rallyAvailable(role);
  const newAnalysis = () => (rallyOn ? router.push('/new/choose') : router.push(settings.guideSeen ? '/new/import' : '/guide'));
  const [list, setList] = useState<AnalysisMeta[]>([]);
  const [rallies, setRallies] = useState<RallyMeta[]>([]);
  const [kind, setKind] = useState<'all' | 'rally'>('all');
  const [profile, setProfile] = useState<string>('all');
  const [loaded, setLoaded] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      Promise.all([listAnalyses(), listRallies()]).then(([l, r]) => {
        if (!alive) return;
        setList(l);
        setRallies(r);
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
  // スイング解析とラリー分析を日付順に混ぜる。「ラリー」で絞り込める（rally-spec §2.1）
  const shownRallies = rallyOn ? rallies.filter((m) => current === 'all' || subjectKey(m.subject) === current) : [];
  const rows: ({ k: 'swing'; m: AnalysisMeta } | { k: 'rally'; m: RallyMeta })[] = [
    ...(kind === 'rally' ? [] : listForProfile(list, current).map((m) => ({ k: 'swing' as const, m }))),
    ...shownRallies.map((m) => ({ k: 'rally' as const, m })),
  ].sort((a, b) => b.m.createdAt.localeCompare(a.m.createdAt));
  const shown = rows;

  return (
    <Screen
      footer={<Button title={s02.newAnalysis} onPress={newAnalysis} />}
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
            <Button title={s02.empty.pick} onPress={newAnalysis} />
          </View>
        </Card>
      ) : null}
      {shownRallies.length ? (
        <View style={ui.wrap}>
          <Chip label={s02.filterAll} selected={kind === 'all'} onPress={() => setKind('all')} />
          <Chip label={rally.home.filter} selected={kind === 'rally'} onPress={() => setKind('rally')} />
        </View>
      ) : null}
      {shown.map((r) =>
        r.k === 'rally' ? <RallyRow key={`r-${r.m.id}`} meta={r.m} onDeleted={() => app.bumpData()} /> : <AnalysisRow key={r.m.id} meta={r.m} onDeleted={() => app.bumpData()} />,
      )}
    </Screen>
  );
}
