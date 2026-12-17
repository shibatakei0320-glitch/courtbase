/** S02 の解析の一覧（端末内のデータから。オフラインでも開ける） */
import { router } from 'expo-router';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { common, fmt, rally, s02, strokeLabel, viewLabel } from '@/copy/ja';
import { homeRowText } from '@/lib/rallyView';
import { deleteRally, type RallyMeta } from '@/storage/rally';
import { daysLeft, formatDateTime } from '@/lib/format';
import { showAllClear } from '@/lib/present';
import { deleteAnalysis } from '@/storage/analyses';
import { COACH_RETENTION_DAYS, type AnalysisMeta } from '@/storage/types';
import { colors, radius, rallyHud, spacing, typography } from '@/theme';

import { Chip, Meta, styles as ui, VerdictBadge } from './ui';

export function AnalysisRow({ meta, showDaysLeft, onDeleted }: { meta: AnalysisMeta; showDaysLeft?: boolean; onDeleted: () => void }) {
  const who = meta.subject.kind === 'child' || meta.subject.kind === 'member' ? fmt(common.childSuffix, { name: meta.subject.name }) : null;
  const confirmDelete = () => {
    const run = async () => {
      await deleteAnalysis(meta.id);
      onDeleted();
    };
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(`${s02.deleteConfirmTitle}\n${s02.deleteConfirmBody}`)) void run();
      return;
    }
    Alert.alert(s02.deleteConfirmTitle, s02.deleteConfirmBody, [
      { text: common.cancel, style: 'cancel' },
      { text: common.delete, style: 'destructive', onPress: () => void run() },
    ]);
  };
  const low = meta.confidenceLevel === 'low' || meta.confidenceLevel === 'none';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={s02.deleteConfirmTitle}
      onPress={() => router.push({ pathname: '/result/[id]', params: { id: meta.id } })}
      onLongPress={confirmDelete}
      style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.surfaceSunken }]}
    >
      <View style={ui.rowBetween}>
        <Text style={[typography.subheading, { color: colors.ink, flex: 1 }]}>
          {strokeLabel[meta.conditions.stroke]}・{viewLabel[meta.conditions.view]}
          {who ? `　${who}` : ''}
        </Text>
        <Meta>{formatDateTime(meta.createdAt)}</Meta>
      </View>
      <View style={ui.wrap}>
        {meta.counts.alert > 0 ? <VerdictBadge level={low ? 'reference' : 'alert'} count={meta.counts.alert} small /> : null}
        {meta.counts.caution > 0 ? <VerdictBadge level={low ? 'reference' : 'caution'} count={meta.counts.caution} small /> : null}
        {meta.counts.reference ? <VerdictBadge level="reference" count={meta.counts.reference} small /> : null}
        {/* 問題なしは、信頼度が低以外で、注意・要確認・参考が0件、問題なしが1件以上のときだけ（ゲート3 D3） */}
        {showAllClear({ ...meta.counts, reference: meta.counts.reference ?? 0 }, meta.confidenceLevel) ? (
          <VerdictBadge level="ok" count={meta.counts.ok} small />
        ) : null}
        {meta.shares.some((s) => !s.revoked) ? <Chip label={s02.badgeShared} style={st.tag} /> : null}
        {meta.hasReply ? <Chip label={s02.badgeReplied} style={[st.tag, { borderColor: colors.coach }]} /> : null}
      </View>
      {showDaysLeft ? <Meta>{fmt(common.daysLeft, { days: daysLeft(meta.createdAt, COACH_RETENTION_DAYS) })}</Meta> : null}
    </Pressable>
  );
}

/** ラリー分析の行：「ラリー」の札と打球数・深い球の割合（要確認・注意のバッジは無い。rally-spec §2.1） */
export function RallyRow({ meta, showDaysLeft, onDeleted }: { meta: RallyMeta; showDaysLeft?: boolean; onDeleted: () => void }) {
  const who = meta.subject.kind === 'child' || meta.subject.kind === 'member' ? fmt(common.childSuffix, { name: meta.subject.name }) : null;
  const confirmDelete = () => {
    const run = async () => {
      await deleteRally(meta.id);
      onDeleted();
    };
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(`${s02.deleteConfirmTitle}\n${s02.deleteConfirmBody}`)) void run();
      return;
    }
    Alert.alert(s02.deleteConfirmTitle, s02.deleteConfirmBody, [
      { text: common.cancel, style: 'cancel' },
      { text: common.delete, style: 'destructive', onPress: () => void run() },
    ]);
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={s02.deleteConfirmTitle}
      onPress={() => router.push({ pathname: '/rally/[id]', params: { id: meta.id } })}
      onLongPress={confirmDelete}
      style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.surfaceSunken }]}
    >
      <View style={ui.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 }}>
          <View style={{ backgroundColor: rallyHud.band, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 2 }}>
            <Text style={[typography.tag, { color: '#FFFFFF' }]}>{rally.home.tag}</Text>
          </View>
          <Text style={[typography.subheading, { color: colors.ink, flex: 1 }]}>
            {rally.name}
            {who ? `　${who}` : ''}
          </Text>
        </View>
        <Meta>{formatDateTime(meta.createdAt)}</Meta>
      </View>
      <Text style={[typography.bodySmall, { color: colors.ink }]}>{homeRowText(meta.summary)}</Text>
      <View style={ui.wrap}>{meta.shares.some((s) => !s.revoked) ? <Chip label={s02.badgeShared} style={st.tag} /> : null}</View>
      {showDaysLeft ? <Meta>{fmt(common.daysLeft, { days: daysLeft(meta.createdAt, COACH_RETENTION_DAYS) })}</Meta> : null}
    </Pressable>
  );
}

const st = StyleSheet.create({
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  tag: { minHeight: 26, paddingHorizontal: spacing.sm },
});
