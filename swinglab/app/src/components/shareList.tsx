/** S14 受信一覧（コーチ）・やりとりの一覧（会員）。最後に取得した一覧を端末に残し、オフラインでも表示する。 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Stroke } from '@/analysis/types';
import type { ShareBox, ShareListItem } from '@/api/types';
import { common, confidenceLabel, fmt, rally, s14, s15, strokeLabel, strokeShortLabel } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { formatRelative } from '@/lib/format';
import { shareBadgeCounts, shareBadges, type BadgeCounts } from '@/lib/present';
import { filterInbox, memberOptions, splitHandled, tabCounts, type InboxTab } from '@/lib/inbox';
import { useApp } from '@/state/app';
import { readJson, writeJson } from '@/storage/kv';
import { readShareBadges, type BadgeMap } from '@/storage/shareBadges';
import { colors, radius, rallyHud, spacing, typography } from '@/theme';

import { Button, Card, Chip, Loading, Meta, Notice, Screen, Segmented, styles as ui, VerdictBadge } from './ui';

export function ShareList({ box, coach }: { box: ShareBox; coach: boolean }) {
  const { api, token } = useApp();
  const [list, setList] = useState<ShareListItem[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [badges, setBadges] = useState<BadgeMap>({});
  const [tab, setTab] = useState<InboxTab>(coach ? 'unread' : 'all');
  const [memberId, setMemberId] = useState<string | null>(null);
  const [stroke, setStroke] = useState<Stroke | null>(null);
  const cacheKey = `shares-${box}`;

  const load = useCallback(async () => {
    const cached = await readJson<ShareListItem[]>(cacheKey);
    setBadges(await readShareBadges());
    if (cached) setList((cur) => cur ?? cached);
    if (!token) return;
    try {
      const res = await api.listShares(box);
      setList(res.items);
      setOffline(false);
      await writeJson(cacheKey, res.items);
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
  const strokes = [...new Set(list.map((s) => s.stroke).filter((x): x is Stroke => !!x))];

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
        <ShareRow key={s.id} item={s} coach={coach} fixed={badges[s.id]} />
      ))}
      {handled.length ? <Meta>{missing.s14.handled}</Meta> : null}
      {handled.map((s) => (
        <ShareRow key={s.id} item={s} coach={coach} fixed={badges[s.id]} />
      ))}
    </Screen>
  );
}

function ShareRow({ item, coach, fixed }: { item: ShareListItem; coach: boolean; fixed?: BadgeCounts }) {
  const name = item.guardianName
    ? fmt(common.guardianOf, { child: item.memberName, guardian: item.guardianName })
    : item.memberName;
  const low = item.confidence === 'low';
  // ラリーの共有：要確認・注意の件数は出さない（判定がないため。rally-spec S28）
  const rallyItem = item.kind === 'rally';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/thread/[id]', params: { id: item.id } })}
      style={({ pressed }) => [st.row, item.unread && st.unread, pressed && { opacity: 0.85 }]}
    >
      <View style={[st.thumb, rallyItem && { backgroundColor: rallyHud.band }]}>
        <Text style={[typography.tag, { color: '#FFFFFF' }]}>{rallyItem ? rally.s28.inboxTag : item.stroke ? strokeShortLabel[item.stroke] : ''}</Text>
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={ui.rowBetween}>
          <View style={[ui.rowStart, { flex: 1, flexWrap: 'wrap' }]}>
            {item.unread ? (
              <View style={st.newTag}>
                <Text style={[typography.tag, { color: '#FFFFFF' }]}>NEW</Text>
              </View>
            ) : null}
            <Text style={[typography.subheading, { color: colors.ink }]}>{coach ? name : (item.coach?.name ?? (item.toFacility ? missing.s13.toFacility : name))}</Text>
            {item.guardianName ? (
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
          {rallyItem
            ? item.rally
              ? item.rally.selfShots === 0 && (item.rally.lowRallies ?? 0) > 0
                ? rally.quality.homeRow
                : fmt(rally.s28.inboxRow, { shots: item.rally.selfShots, deep: item.rally.deep.count, of: item.rally.deep.of, measured: item.rally.speed.measured, total: item.rally.speed.total })
              : rally.name
            : item.stroke
              ? strokeLabel[item.stroke]
              : ''}
        </Meta>
        {rallyItem ? null : (
        <View style={ui.wrap}>
          {/* サーバーの reference を優先。返さない版では一度開いた共有の数え直し（qa D12） */}
          {shareBadges(shareBadgeCounts(item.counts, null, fixed), low).map((b) => (
            <VerdictBadge key={b.level} level={b.level} count={b.count} small />
          ))}
          {item.confidence ? (
            <Text style={[typography.label, { color: colors.ink2, alignSelf: 'center' }]}>{confidenceLabel[item.confidence]}</Text>
          ) : null}
        </View>
        )}
        {item.lastComment ? (
          <Text numberOfLines={1} style={[typography.bodySmall, { color: colors.ink2 }]}>
            {item.lastComment.by === 'staff'
              ? fmt(missing.s14.lastFrom, { who: s15.coachBadge })
              : item.guardianName
                ? fmt(missing.s14.lastFrom, { who: s15.guardianBadge })
                : ''}
            「{item.lastComment.excerpt}」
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
