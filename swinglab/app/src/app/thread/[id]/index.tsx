/**
 * S15 やりとり：解析の要約・コメント（会員は右・コーチは左）・コマつきコメント・書き込みへの入口。
 * 自分のコメントは長押しで削除（「削除されました」として残る）。
 */
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { ShareComment } from '@/api/types';
import { confirmAsync, notify } from '@/components/confirm';
import { Button, Card, H2, Loading, Meta, Notice, Screen, VerdictBadge } from '@/components/ui';
import { common, confidenceLabel, fmt, s13, s15, s16, strokeLabel, viewLabel } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { apiErrorText } from '@/lib/apiErrors';
import { formatDateTime, formatSec } from '@/lib/format';
import { shareBadgeCounts, shareBadges } from '@/lib/present';
import { MAX_COMMENT } from '@/lib/share';
import { useApp } from '@/state/app';
import { WriteBlockedNote } from '@/components/writeBlock';
import { useShare } from '@/state/useShare';
import { RallyShareTop, rallyShotsOf } from '@/components/rallyThread';
import { shotAtTime, shotChip } from '@/lib/rallyView';
import { listRallies } from '@/storage/rally';
import { addShareToRecord, listAnalyses } from '@/storage/analyses';
import { colors, radius, spacing, typography } from '@/theme';

export default function Thread() {
  const { id, t: tParam } = useLocalSearchParams<{ id: string; t?: string }>();
  const app = useApp();
  const { api, role, token } = app;
  const { detail, loading, gone, offline, reload } = useShare(id);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [attachT, setAttachT] = useState<number | null>(tParam != null && tParam !== '' ? Number(tParam) : null);

  // 開いたら既読にする・戻ってきたら読み直す
  useFocusEffect(
    useCallback(() => {
      if (!token || !id) return;
      api.markRead(id).catch(() => undefined);
      void reload();
    }, [api, id, reload, token]),
  );

  if (!token) {
    return (
      <Screen>
        <Notice tone="warn">{s13.errors.needLogin}</Notice>
        <Button title={s16.account.login} onPress={() => router.push('/welcome')} />
      </Screen>
    );
  }
  if (loading && !detail) return <Loading />;
  if (gone || !detail) {
    return (
      <>
        <Stack.Screen options={{ title: s15.title }} />
        <Screen>
          <Notice tone="warn">{gone ? s15.revoked : common.networkError}</Notice>
          {!gone ? <Button kind="secondary" title={common.retry} onPress={reload} /> : null}
        </Screen>
      </>
    );
  }

  const isCoach = role === 'staff';
  const low = detail.confidence === 'low';
  const title = isCoach
    ? detail.guardianName
      ? fmt(common.guardianOf, { child: detail.memberName, guardian: detail.guardianName })
      : detail.memberName
    : (detail.coach?.name ?? (detail.toFacility ? missing.s13.toFacility : s15.title));
  const comments = detail.comments;
  const canRevoke = !isCoach && detail.from !== 'staff' && !app.writeBlock;

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await api.postComment(detail.id, { body, ...(attachT != null ? { t: attachT } : {}) });
      setText('');
      setAttachT(null);
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'consent_required') notify(s13.errors.receiveOff);
      else notify(apiErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const removeComment = async (c: ShareComment) => {
    if (!c.mine || c.deleted) return;
    if (!(await confirmAsync(common.delete, s15.deleteConfirm, common.delete, true))) return;
    try {
      await api.deleteComment(detail.id, c.id);
      await reload();
    } catch (e) {
      notify(apiErrorText(e));
    }
  };

  const revoke = async () => {
    if (!(await confirmAsync(s13.revokeConfirmTitle, s13.revokeConfirmBody, s13.revoke, true))) return;
    try {
      await api.deleteShare(detail.id);
      // 端末内の解析の「共有済み」も外す
      const metas = await listAnalyses();
      const m = metas.find((x) => x.shares.some((s) => s.id === detail.id));
      const s = m?.shares.find((x) => x.id === detail.id);
      if (m && s) await addShareToRecord(m.id, { ...s, revoked: true });
      app.bumpData();
      router.back();
    } catch (e) {
      notify(apiErrorText(e));
    }
  };

  const openViewer = (t?: number | null) =>
    router.push({ pathname: '/thread/[id]/viewer', params: { id: detail.id, ...(t != null ? { t: String(t) } : {}) } });
  // ラリー：コメントのチップは「3球目」の形。送った側の端末にラリーがあれば、動画のその球を開く
  const rallyShots = detail.kind === 'rally' ? rallyShotsOf(detail) : null;
  const chipLabel = (t: number, saved = false) => {
    if (rallyShots) {
      const s = shotAtTime(rallyShots, t);
      if (s) return shotChip(s);
    }
    return saved ? fmt(s15.frameChip, { sec: formatSec(t) }) : fmt(missing.s15.frameAttached, { sec: formatSec(t) });
  };
  const openChip = async (t?: number | null) => {
    if (rallyShots && t != null) {
      const s = shotAtTime(rallyShots, t);
      const local = (await listRallies()).find((m) => m.shares.some((x) => x.id === detail.id));
      if (s && local) {
        router.push({ pathname: '/rally/[id]', params: { id: local.id, seq: String(s.seq) } });
        return;
      }
      if (!detail.stills.some((x) => Math.abs(x.t - t) < 0.05)) return;
    }
    openViewer(t);
  };

  return (
    <>
      <Stack.Screen options={{ title }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <Screen
          footer={
            app.writeBlock ? (
              <WriteBlockedNote block={app.writeBlock} action="comment" />
            ) : (
            <View style={{ gap: spacing.xs }}>
              {attachT != null ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <FrameChip label={chipLabel(attachT)} />
                  <Button kind="link" title={missing.s15.removeFrame} onPress={() => setAttachT(null)} />
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end' }}>
                <TextInput
                  value={text}
                  onChangeText={(v) => setText(v.slice(0, MAX_COMMENT))}
                  placeholder={s15.inputPlaceholder}
                  placeholderTextColor={colors.inkMuted}
                  multiline
                  accessibilityLabel={s15.inputPlaceholder}
                  style={[
                    typography.body,
                    {
                      flex: 1,
                      color: colors.ink,
                      minHeight: 48,
                      maxHeight: 140,
                      borderWidth: 1,
                      borderColor: colors.border,
                      borderRadius: radius.md,
                      paddingHorizontal: spacing.md,
                      paddingVertical: spacing.sm,
                      backgroundColor: colors.surface,
                    },
                  ]}
                />
                <View style={{ width: 96 }}>
                  <Button title={s15.send} onPress={send} busy={busy} disabled={!text.trim() || offline} />
                </View>
              </View>
              {text.length > MAX_COMMENT * 0.9 ? <Meta>{fmt(s15.maxLength, { max: MAX_COMMENT })}</Meta> : null}
            </View>
            )
          }
        >
          {offline ? <Notice tone="warn">{common.offlineNote}</Notice> : null}
          {detail.kind === 'rally' ? (
            <RallyShareTop
              detail={detail}
              isCoach={isCoach}
              onComment={(s) => setAttachT(s.t)}
              onOpenStill={(t) => openViewer(t)}
            />
          ) : (
          <Card>
            <H2>{s15.summaryHeading}</H2>
            <Text style={[typography.subheading, { color: colors.ink }]}>
              {strokeLabel[detail.stroke]}・{viewLabel[detail.view]}
            </Text>
            <Meta>{formatDateTime(detail.recordedAt ?? detail.createdAt)}</Meta>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' }}>
              {/* 中身から数え直す（古いエンジンで送った共有の腰の注意は「参考」。qa D12） */}
              {shareBadges(shareBadgeCounts(detail.counts, detail.result), low).map((b) => (
                <VerdictBadge key={b.level} level={b.level} count={b.count} small />
              ))}
              {detail.confidence ? <Meta>{confidenceLabel[detail.confidence]}</Meta> : null}
            </View>
            <Meta>{s15.notDiagnosis}</Meta>
            {detail.note ? (
              <View style={{ backgroundColor: colors.memberTint, borderRadius: radius.md, padding: spacing.md }}>
                <Text style={[typography.body, { color: colors.ink }]}>{detail.note}</Text>
              </View>
            ) : null}
            <Button kind="secondary" title={s15.openViewer} onPress={() => openViewer(null)} />
          </Card>
          )}
          {isCoach && detail.kind !== 'rally' ? <Notice>{s15.coachHint}</Notice> : null}

          {comments.length === 0 ? <Meta>{isCoach ? s15.emptyCoach : s15.emptyMember}</Meta> : null}
          {comments.map((c) => (
            <Bubble key={c.id} c={c} chip={c.t != null ? chipLabel(c.t, true) : null} onLongPress={() => removeComment(c)} onFrame={() => openChip(c.t)} />
          ))}
          {canRevoke ? <Button kind="link" title={s13.revoke} onPress={revoke} /> : null}
          {!isCoach && detail.from !== 'staff' && app.writeBlock === 'junior' ? <WriteBlockedNote block="junior" action="revoke" /> : null}
        </Screen>
      </KeyboardAvoidingView>
    </>
  );
}

function FrameChip({ label, onPress }: { label: string; onPress?: () => void }) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={{
        alignSelf: 'flex-start',
        minHeight: 32,
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        borderRadius: radius.pill,
        backgroundColor: colors.videoBg,
      }}
    >
      <Text style={[typography.tag, { color: colors.inkInverse }]}>▶ {label}</Text>
    </Pressable>
  );
}

function Bubble({ c, chip, onLongPress, onFrame }: { c: ShareComment; chip: string | null; onLongPress: () => void; onFrame: () => void }) {
  const staff = c.author?.kind === 'staff';
  // 自分は右、相手は左
  const right = !!c.mine;
  const badge = staff ? s15.coachBadge : c.author?.asGuardian ? s15.guardianBadge : null;
  return (
    <View style={{ alignItems: right ? 'flex-end' : 'flex-start', gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        {badge ? (
          <View style={{ borderRadius: radius.pill, paddingHorizontal: spacing.sm, backgroundColor: staff ? colors.coach : colors.member }}>
            <Text style={[typography.tag, { color: colors.inkInverse }]}>{badge}</Text>
          </View>
        ) : null}
        <Meta>{c.author?.name ?? ''}</Meta>
        <Meta>{formatDateTime(c.createdAt)}</Meta>
      </View>
      <Pressable
        onLongPress={onLongPress}
        accessibilityHint={c.mine && !c.deleted ? s15.deleteConfirm : undefined}
        style={{
          maxWidth: '86%',
          gap: spacing.xs,
          padding: spacing.md,
          borderRadius: radius.lg,
          backgroundColor: c.deleted ? colors.surfaceSunken : staff ? colors.coachTint : colors.memberTint,
          borderWidth: 1,
          borderColor: staff ? colors.coach : colors.memberBorder,
        }}
      >
        {c.deleted ? (
          <Text style={[typography.bodySmall, { color: colors.inkMuted, fontStyle: 'italic' }]}>{s15.deleted}</Text>
        ) : (
          <Text style={[typography.body, { color: colors.ink }]}>{c.body}</Text>
        )}
        {!c.deleted && c.t != null ? (
          <FrameChip label={`${chip ?? fmt(s15.frameChip, { sec: formatSec(c.t) })}${c.drawing ? `・${missing.s15.drawingSaved}` : ''}`} onPress={onFrame} />
        ) : null}
      </Pressable>
    </View>
  );
}
