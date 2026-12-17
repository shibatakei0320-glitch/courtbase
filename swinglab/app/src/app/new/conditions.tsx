/** S05 ストローク・利き手・撮影方向（＋誰のスイングか）。測れない項目の数は rules.json の views から出す。 */
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { defaultRules } from '@/analysis/defaultRules';
import type { Hand, Stroke, View as ViewDir } from '@/analysis/types';
import type { MembersResponse } from '@/api/types';
import { Button, Card, Chip, H2, Meta, Notice, Screen, Segmented, styles as ui } from '@/components/ui';
import { common, fmt, handLabel, rally, s05, strokeLabel, viewDescription, viewLabel } from '@/copy/ja';
import { viewCoverage } from '@/lib/present';
import { useApp } from '@/state/app';
import type { Subject } from '@/storage/types';
import { colors, radius, spacing, typography } from '@/theme';

const STROKES: Stroke[] = ['serve', 'forehand', 'backhand_one', 'backhand_two'];
const HANDS: Hand[] = ['right', 'left'];
const VIEWS: ViewDir[] = ['side', 'back', 'front'];

export default function Conditions() {
  const { draft, setDraft, settings, updateSettings, role, me, api } = useApp();
  const last = draft?.conditions ?? settings.lastConditions;
  const fromRally = draft?.fromRally;
  // ラリー分析の1球から来たとき：ストローク＝判定（空欄なら選んでもらう）、利き手＝ラリーの値、撮影方向＝真後ろ（rally-spec §5）
  const [stroke, setStroke] = useState<Stroke | null>(fromRally ? fromRally.stroke : (last?.stroke ?? null));
  const [hand, setHand] = useState<Hand | null>(fromRally ? fromRally.hand : (last?.hand ?? null));
  const [view, setView] = useState<ViewDir | null>(fromRally ? 'back' : (last?.view ?? null));
  const [subject, setSubject] = useState<Subject>(draft?.subject ?? (role === 'staff' ? { kind: 'none' } : { kind: 'self' }));
  const [members, setMembers] = useState<MembersResponse['members'] | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    if (role !== 'staff') return;
    let alive = true;
    const t = setTimeout(() => {
      api
        .members(q)
        .then((r) => alive && setMembers(r.members))
        .catch(() => alive && setMembers([]));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [api, q, role]);

  if (!draft) {
    return (
      <Screen>
        <Button title={common.back} onPress={() => router.replace('/new/import')} />
      </Screen>
    );
  }

  const unmeasurable = stroke && view ? viewCoverage(defaultRules, stroke, view).unmeasurable.length : 0;
  const ready = !!stroke && !!hand && !!view;

  const analyze = async () => {
    if (!stroke || !hand || !view) return;
    const conditions = { stroke, hand, view };
    await updateSettings({ lastConditions: conditions });
    setDraft({ ...draft, conditions, subject });
    router.push('/new/analyzing');
  };

  const subjectKeyOf = (s: Subject) => (s.kind === 'self' || s.kind === 'none' ? s.kind : `${s.kind}:${s.memberId}`);
  const sel = subjectKeyOf(subject);

  return (
    <>
      <Stack.Screen options={{ title: s05.title }} />
      <Screen
        footer={
          <View style={{ flex: 1, gap: spacing.xs }}>
            {!ready ? <Meta>{s05.incomplete}</Meta> : null}
            <Button title={s05.analyze} onPress={analyze} disabled={!ready} />
          </View>
        }
      >
        {fromRally ? <Notice tone="warn">{rally.toSwing.s05Note}</Notice> : null}
        {role !== 'guest' ? (
          <Card>
            <H2>{s05.whoHeading}</H2>
            {role === 'staff' ? (
              <>
                <Chip label={s05.coachNoMember} selected={sel === 'none'} onPress={() => setSubject({ kind: 'none' })} />
                <Text style={[typography.label, { color: colors.ink2 }]}>{s05.coachPickMember}</Text>
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  placeholder={s05.memberSearch}
                  placeholderTextColor={colors.inkMuted}
                  accessibilityLabel={s05.memberSearch}
                  style={input}
                />
                {members?.some((m) => m.myClass) ? <Meta>{s05.myClassesFirst}</Meta> : null}
                <View style={ui.wrap}>
                  {(members ?? []).map((m) => (
                    <Chip
                      key={m.id}
                      label={m.name}
                      selected={sel === `member:${m.id}`}
                      onPress={() => setSubject({ kind: 'member', memberId: m.id, name: m.name, junior: m.junior })}
                    />
                  ))}
                </View>
              </>
            ) : (
              <View style={ui.wrap}>
                <Chip label={s05.whoSelf} selected={sel === 'self'} onPress={() => setSubject({ kind: 'self', memberId: me?.user.id, name: me?.user.name })} />
                {(me?.children ?? []).map((c) => (
                  <Chip
                    key={c.id}
                    label={fmt(common.childSuffix, { name: c.name })}
                    selected={sel === `child:${c.id}`}
                    onPress={() => setSubject({ kind: 'child', memberId: c.id, name: c.name })}
                  />
                ))}
              </View>
            )}
          </Card>
        ) : null}
        <Card>
          <H2>{s05.strokeHeading}</H2>
          <View style={ui.wrap}>
            {STROKES.map((s) => (
              <Chip key={s} label={strokeLabel[s]} selected={stroke === s} onPress={() => setStroke(s)} />
            ))}
          </View>
        </Card>
        <Card>
          <H2>{s05.handHeading}</H2>
          <Segmented
            value={hand ?? ('' as Hand)}
            onChange={setHand}
            options={HANDS.map((h) => ({ value: h, label: handLabel[h] }))}
          />
        </Card>
        <Card>
          <H2>{s05.viewHeading}</H2>
          <Meta>{s05.viewHelp}</Meta>
          <Segmented
            value={view ?? ('' as ViewDir)}
            onChange={setView}
            options={VIEWS.map((v) => ({ value: v, label: viewLabel[v] }))}
          />
          {view ? <Meta>{viewDescription[view]}</Meta> : null}
          {stroke && view && unmeasurable > 0 ? <Notice tone="warn">{fmt(s05.unmeasurableCount, { count: unmeasurable })}</Notice> : null}
        </Card>
      </Screen>
    </>
  );
}

const input = {
  minHeight: 48,
  borderWidth: 1.5,
  borderColor: colors.border,
  borderRadius: radius.md,
  paddingHorizontal: spacing.md,
  fontSize: 16,
  color: colors.ink,
  backgroundColor: colors.surface,
} as const;
