/**
 * S21 ラリー動画を選ぶ：動画（OS 標準のピッカー）、誰のラリーか、利き手、範囲（初期値は動画全体、最大10分【仮置き】）。
 * 元の動画は変更しない。30fps 未満は解析しない【仮置き】。
 */
import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Linking, Text, TextInput, View, type GestureResponderEvent } from 'react-native';

import type { Hand } from '@/analysis/types';
import type { MembersResponse } from '@/api/types';
import { Body, Button, Card, Chip, H2, Meta, Notice, Screen, Segmented, styles as ui } from '@/components/ui';
import { common, fmt, handLabel, permissions, rally, s04 } from '@/copy/ja';
import { clock } from '@/lib/rallyView';
import { seekTo } from '@/lib/player';
import { useApp } from '@/state/app';
import { rallyDraft } from '@/state/rallyRun';
import type { Subject } from '@/storage/types';
import { colors, radius, spacing, typography } from '@/theme';
import { RallyGate } from '@/components/rallyGate';

const c = rally.s21;
/** 範囲の上限（分）【仮置き：開発部の処理時間の実測で確定】 */
const RALLY_MAX_MIN = 10;
const RALLY_MIN_FPS = 30;

type Picked = { uri: string; duration: number; width: number; height: number };

export default function RallyImport() {
  return (
    <RallyGate>
      <RallyImportScreen />
    </RallyGate>
  );
}

function RallyImportScreen() {
  const params = useLocalSearchParams<{ uri?: string; duration?: string; w?: string; h?: string }>();
  const { role, me, api, settings, updateSettings } = useApp();
  const prev = rallyDraft.get();
  const [picked, setPicked] = useState<Picked | null>(
    params.uri
      ? { uri: params.uri, duration: Number(params.duration) || 0, width: Number(params.w) || 0, height: Number(params.h) || 0 }
      : prev
        ? { uri: prev.videoUri, duration: prev.duration, width: prev.width, height: prev.height }
        : null,
  );
  const [range, setRange] = useState(prev?.range ?? { start: 0, end: picked?.duration ?? 0 });
  const [fps, setFps] = useState<number | null>(prev?.fps ?? null);
  const [hand, setHand] = useState<Hand>(prev?.hand ?? settings.lastRallyHand ?? settings.lastConditions?.hand ?? 'right');
  const [subject, setSubject] = useState<Subject>(prev?.subject ?? (role === 'staff' ? { kind: 'none' } : { kind: 'self', memberId: me?.user.id, name: me?.user.name }));
  const [members, setMembers] = useState<MembersResponse['members'] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const player = useVideoPlayer(picked?.uri ?? null, (p) => {
    p.muted = true;
    p.loop = false;
  });

  useEffect(() => {
    const sub = player.addListener('sourceLoad', (e) => {
      const d = e.duration ?? player.duration;
      setPicked((p) => (p && !(p.duration > 0) && d > 0 ? { ...p, duration: d } : p));
      if (d > 0) setRange((r) => (r.end > 0 ? r : { start: 0, end: d }));
      const fr = e.availableVideoTracks?.find((v) => v.frameRate)?.frameRate ?? null;
      setFps(fr ? Math.round(fr) : null);
    });
    return () => sub.remove();
  }, [player]);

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

  const pick = async () => {
    setError(null);
    const perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    if (perm.status === 'denied' && !perm.canAskAgain) {
      setDenied(true);
      return;
    }
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1, allowsMultipleSelection: false });
      if (r.canceled || !r.assets[0]) return;
      const a = r.assets[0];
      if (a.type && a.type !== 'video') return setError(s04.errors.unsupported);
      const duration = (a.duration ?? 0) / 1000;
      setPicked({ uri: a.uri, duration, width: a.width, height: a.height });
      setRange({ start: 0, end: duration });
      setFps(null);
    } catch {
      setError(s04.errors.unsupported);
    }
  };

  const len = range.end - range.start;
  const tooLowFps = fps != null && fps < RALLY_MIN_FPS - 1;
  const tooLong = len > RALLY_MAX_MIN * 60;
  const portrait = !!picked && picked.height > picked.width;
  const ok = !!picked && len >= 1 && !tooLowFps && !tooLong;

  const analyze = async () => {
    if (!picked) return;
    await updateSettings({ lastRallyHand: hand });
    rallyDraft.set({ videoUri: picked.uri, duration: picked.duration, width: picked.width, height: picked.height, fps, range, hand, subject });
    router.push('/rally/analyzing');
  };

  const sel = subject.kind === 'self' || subject.kind === 'none' ? subject.kind : `${subject.kind}:${subject.memberId}`;

  return (
    <>
      <Stack.Screen options={{ title: c.title }} />
      <Screen footer={<Button title={c.analyze} onPress={analyze} disabled={!ok} />}>
        {denied ? (
          <Card>
            <Body>{permissions.denied.photoLibrary}</Body>
            <Button kind="secondary" title={permissions.denied.openSettings} onPress={() => Linking.openSettings()} />
          </Card>
        ) : null}
        {error ? <Notice tone="warn">{error}</Notice> : null}
        {!picked ? (
          <Card>
            <Body>{permissions.prePrompt.photoLibrary.body}</Body>
            <Button title={c.pick} onPress={pick} />
          </Card>
        ) : (
          <>
            <View style={{ width: '100%', aspectRatio: picked.width && picked.height ? Math.max(0.5, Math.min(picked.width / picked.height, 1.8)) : 16 / 9, maxHeight: 320, backgroundColor: colors.videoBg, borderRadius: radius.lg, overflow: 'hidden' }}>
              <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} />
            </View>
            <Meta>{fmt(c.info, { duration: clock(picked.duration), fps: fps ?? '—' })}</Meta>
            {tooLowFps ? <Notice tone="alert">{fmt(c.errors.tooLowFps, { fps: fps ?? 0 })}</Notice> : null}
            {portrait ? <Notice tone="warn">{c.errors.portrait}</Notice> : null}
            <Button kind="link" title={c.pick} onPress={pick} />
          </>
        )}

        {role !== 'guest' ? (
          <Card>
            <H2>{c.whoHeading}</H2>
            {role === 'staff' ? (
              <>
                <Chip label={c.coachNoMember} selected={sel === 'none'} onPress={() => setSubject({ kind: 'none' })} />
                <Text style={[typography.label, { color: colors.ink2 }]}>{c.coachPickMember}</Text>
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  placeholder={c.coachPickMember}
                  placeholderTextColor={colors.inkMuted}
                  accessibilityLabel={c.coachPickMember}
                  style={{ minHeight: 48, borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 16, color: colors.ink, backgroundColor: colors.surface }}
                />
                <View style={ui.wrap}>
                  {(members ?? []).map((m) => (
                    <Chip key={m.id} label={m.name} selected={sel === `member:${m.id}`} onPress={() => setSubject({ kind: 'member', memberId: m.id, name: m.name, junior: m.junior })} />
                  ))}
                </View>
              </>
            ) : (
              <View style={ui.wrap}>
                <Chip label={c.whoSelf} selected={sel === 'self'} onPress={() => setSubject({ kind: 'self', memberId: me?.user.id, name: me?.user.name })} />
                {(me?.children ?? []).map((ch) => (
                  <Chip
                    key={ch.id}
                    label={fmt(common.childSuffix, { name: ch.name })}
                    selected={sel === `child:${ch.id}`}
                    onPress={() => setSubject({ kind: 'child', memberId: ch.id, name: ch.name })}
                  />
                ))}
              </View>
            )}
          </Card>
        ) : null}

        <Card>
          <H2>{c.handHeading}</H2>
          <Segmented value={hand} onChange={setHand} options={(['right', 'left'] as Hand[]).map((h) => ({ value: h, label: handLabel[h] }))} />
          <Meta>{c.nearPlayer}</Meta>
        </Card>

        {picked && picked.duration > 0 ? (
          <Card>
            <H2>{c.rangeHeading}</H2>
            <Chip label={c.rangeAll} selected={range.start === 0 && Math.abs(range.end - picked.duration) < 0.01} onPress={() => setRange({ start: 0, end: picked.duration })} />
            <RangeBar
              duration={picked.duration}
              range={range}
              onChange={(r, which) => {
                setRange(r);
                player.pause();
                seekTo(player, which === 'start' ? r.start : r.end);
              }}
            />
            <Meta>{`${clock(range.start)} 〜 ${clock(range.end)}`}</Meta>
            <Meta>{c.rangeHint}</Meta>
            {tooLong ? <Notice tone="alert">{fmt(c.errors.tooLong, { max: RALLY_MAX_MIN })}</Notice> : null}
          </Card>
        ) : null}
      </Screen>
    </>
  );
}

/** 範囲のつまみ（ドラッグした位置に近い方のつまみを動かす）。1秒より短くしない */
function RangeBar({ duration, range, onChange }: { duration: number; range: { start: number; end: number }; onChange: (r: { start: number; end: number }, which: 'start' | 'end') => void }) {
  const [w, setW] = useState(0);
  const [which, setWhich] = useState<'start' | 'end'>('start');
  const toSec = (x: number) => Math.max(0, Math.min(duration, (x / Math.max(1, w)) * duration));
  const move = (e: GestureResponderEvent, grant: boolean) => {
    const sec = toSec(e.nativeEvent.locationX);
    let h = which;
    if (grant) {
      h = Math.abs(sec - range.start) <= Math.abs(sec - range.end) ? 'start' : 'end';
      setWhich(h);
    }
    const r = h === 'start' ? { start: Math.min(sec, range.end - 1), end: range.end } : { start: range.start, end: Math.max(sec, range.start + 1) };
    onChange({ start: Math.round(Math.max(0, r.start) * 100) / 100, end: Math.round(Math.min(duration, r.end) * 100) / 100 }, h);
  };
  const sx = (range.start / duration) * w;
  const ex = (range.end / duration) * w;
  return (
    <View
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => move(e, true)}
      onResponderMove={(e) => move(e, false)}
      accessibilityRole="adjustable"
      style={{ height: 48, justifyContent: 'center' }}
    >
      <View pointerEvents="none" style={{ height: 10, borderRadius: 5, backgroundColor: colors.surfaceSunken }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: sx, width: Math.max(2, ex - sx), height: 10, borderRadius: 5, backgroundColor: colors.primary }} />
      {[sx, ex].map((x, i) => (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: x - 14, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 3, borderColor: colors.primary }} />
      ))}
    </View>
  );
}
