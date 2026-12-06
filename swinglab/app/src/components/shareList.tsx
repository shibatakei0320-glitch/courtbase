/** S14 受信一覧（コーチ）・やりとりの一覧（会員）。最後に取得した一覧を端末に残し、オフラインでも表示する。 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Stroke } from '@/analysis/types';
import type { ShareBox, ShareListItem } from '@/api/types';
import { common, confidenceLabel, fmt, s14, s15, strokeLabel, strokeShortLabel } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { formatRelative } from '@/lib/format';
import { filterInbox, memberOptions, splitHandled, tabCounts, type InboxTab } from '@/lib/inbox';
import { useApp } from '@/state/app';
import { readJson, writeJson } from '@/storage/kv';
import { colors, radius, spacing, typography } from '@/theme';

import { Button, Card, Chip, Loading, Meta, Notice, Screen, Segmented, styles as ui, VerdictBadge } from './ui';

export function ShareList({ box, coach }: { box: ShareBox; coach: boolean }) {
  const { api, token } = useApp();
  const [list, setList] = useState<ShareListItem[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [tab, setTab] = useState<InboxTab>(coach ? 'unread' : 'all');
  const [memberId, setMemberId] = useState<string | null>(null);
  const [stroke, setStroke] = useState<Stroke | null>(null);
  const cacheKey = `shares-${box}`;

  const load = useCallback(async () => {
    const cached = await readJson<ShareListItem[]>(cacheKey);
    if (cached) setList((cur) => cur ?? cached);
    if (!token) return;
    try {
      const res = await api.listShares(box, 'all');
      setList(res.shares);
      setOffline(false);
      await writeJson(cacheKey, res.shares);
    } catch {
      setOffline(true);
      setList((cur) => cur ?? []);
    }
  }, [api, box, cacheKey, token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!token) {
    return (
      <Screen>
        <Notice>{missing.s16.loginToShare}</Notice>
        <Button title={common.ok} onPress={() => router.push('/welcome')} />
      </Screen>
    );
  }
  if (!list) return <Loading label={common.loading} />;

  const counts = tabCounts(list);
  const shown = filterInbox(list, tab, { memberId, stroke });
  const { open, handled } = tab === 'all' ? splitHandled(shown) : { open: shown, handled: [] };
  const members = memberOptions(list);
  const strokes = [...new Set(list.map((s) => s.stroke))];

  return (
    <Screen>
      {coach ? <Meta>{missing.s14.subtitle}</Meta> : null}
      {offline ? <Notice tone="warn">{s14.offline}</Notice> : null}
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'unread', label: `${s14.tabs.unread} ${counts.unread}` },
          { value: 'waiting', label: `${s14.tabs.waiting} ${counts.waiting}` },
          { value: 'all', label: s14.tabs.all },
        ]}
      />
      {coach && members.length > 1 ? (
        <View style={ui.wrap}>
          <Chip label={`${s14.filterMember}：${missing.s14.filterReset}`} selected={!memberId} onPress={() => setMemberId(null)} />
          {members.map((m) => (
            <Chip key={m.id} label={m.name} selected={memberId === m.id} onPress={() => setMemberId(m.id)} />
          ))}
        </View>
      ) : null}
      {strokes.length > 1 ? (
        <View style={ui.wrap}>
          <Chip label={`${s14.filterStroke}：${missing.s14.filterReset}`} selected={!stroke} onPress={() => setStroke(null)} />
          {strokes.map((s) => (
            <Chip key={s} label={strokeShortLabel[s]} selected={stroke === s} onPress={() => setStroke(s)} />
          ))}
        </View>
      ) : null}
      {shown.length === 0 ? (
        <Card>
          <Text style={[typography.body, { color: colors.ink2 }]}>{tab === 'waiting' ? s14.emptyWaiting : s14.empty}</Text>
        </Card>
      ) : null}
      {open.map((s) => (
        <ShareRow key={s.id} item={s} coach={coach} />
      ))}
      {handled.length ? <Meta>{missing.s14.handled}</Meta> : null}
      {handled.map((s) => (
        <ShareRow key={s.id} item={s} coach={coach} />
      ))}
    </Screen>
  );
}

function ShareRow({ item, coach }: { item: ShareListItem; coach: boolean }) {
  const name = item.guardianName
    ? fmt(common.guardianOf, { child: item.memberName, guardian: item.guardianName })
    : item.memberName;
  const low = item.confidenceLevel === 'low';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/thread/[id]', params: { id: item.id } })}
      style={({ pressed }) => [st.row, item.unread && st.unread, pressed && { opacity: 0.85 }]}
    >
      <View style={st.thumb}>
        <Text style={[typography.tag, { color: '#FFFFFF' }]}>{strokeShortLabel[item.stroke]}</Text>
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={ui.rowBetween}>
          <View style={[ui.rowStart, { flex: 1, flexWrap: 'wrap' }]}>
            {item.unread ? (
              <View style={st.newTag}>
                <Text style={[typography.tag, { color: '#FFFFFF' }]}>NEW</Text>
              </View>
            ) : null}
            <Text style={[typography.subheading, { color: colors.ink }]}>{coach ? name : (item.coachName ?? '')}</Text>
            {item.junior ? (
              <View style={st.juniorTag}>
                <Text style={[typography.tag, { color: colors.ink2 }]}>{common.juniorTag}</Text>
              </View>
            ) : null}
            {item.waiting ? (
              <View style={st.waitTag}>
                <Text style={[typography.tag, { color: colors.coach }]}>{s14.tabs.waiting}</Text>
              </View>
            ) : null}
          </View>
          <Meta>{formatRelative(item.updatedAt ?? item.createdAt)}</Meta>
        </View>
        <Meta>
          {strokeLabel[item.stroke]}
          {item.className ? `・${item.className}` : ''}
        </Meta>
        <View style={ui.wrap}>
          {item.counts.alert ? <VerdictBadge level={low ? 'reference' : 'alert'} count={item.counts.alert} small /> : null}
          {item.counts.caution ? <VerdictBadge level={low ? 'reference' : 'caution'} count={item.counts.caution} small /> : null}
          {!item.counts.alert && !item.counts.caution && item.counts.unknown ? (
            <VerdictBadge level="unknown" count={item.counts.unknown} small />
          ) : null}
          {!item.counts.alert && !item.counts.caution && item.counts.ok ? <VerdictBadge level="ok" count={item.counts.ok} small /> : null}
          {item.confidenceLevel ? (
            <Text style={[typography.label, { color: colors.ink2, alignSelf: 'center' }]}>{confidenceLabel[item.confidenceLevel]}</Text>
          ) : null}
        </View>
        {item.lastComment ? (
          <Text numberOfLines={1} style={[typography.bodySmall, { color: colors.ink2 }]}>
            {item.lastComment.authorKind === 'guardian'
              ? fmt(missing.s14.lastFrom, { who: s15.guardianBadge })
              : item.lastComment.authorKind === 'staff'
                ? fmt(missing.s14.lastFrom, { who: s15.coachBadge })
                : ''}
            「{item.lastComment.body}」
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    padding: spacing.md,
  },
  unread: { borderLeftWidth: 8, borderLeftColor: colors.primary },
  thumb: {
    width: 64,
    height: 84,
    borderRadius: radius.md,
    backgroundColor: '#2E5A6B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  newTag: { backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: 6 },
  juniorTag: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSunken, borderRadius: radius.sm, paddingHorizontal: 6 },
  waitTag: { borderWidth: 1, borderColor: colors.coach, backgroundColor: colors.coachTint, borderRadius: radius.sm, paddingHorizontal: 6 },
});
