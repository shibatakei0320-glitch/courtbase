/**
 * S15 のビューア：共有された骨格（と静止画）をコマ送りで見る。動画は共有されない。
 * コーチはコマに書き込み（手書き・線・矢印・円・角度、3色）をして、コメントとして送る。
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { Drawing, PenColor, SwingShareDetail } from '@/api/types';
import { RallyStillViewer } from '@/components/rallyStillViewer';
import { notify } from '@/components/confirm';
import { DrawPad, FrameStage, PenPicker, Scrubber, StageButton, type PendingShape } from '@/components/frameStage';
import type { IconName } from '@/components/icons';
import { Button, Loading, Notice, Screen } from '@/components/ui';
import { coachMemos, common, s10, s13, s15 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { apiErrorText } from '@/lib/apiErrors';
import { splitByColor, type DrawTool } from '@/lib/drawing';
import { attentionMarkers, neighborMarker } from '@/lib/markers';
import { canCommentOnFrame } from '@/lib/permissions';
import { MAX_COMMENT } from '@/lib/share';
import { frameAtTime, frameIsMissing, resultOnTrack } from '@/lib/track';
import { useApp } from '@/state/app';
import { useShare } from '@/state/useShare';
import { colors, radius, spacing, typography } from '@/theme';

const TOOLS: { tool: DrawTool; icon: IconName }[] = [
  { tool: 'free', icon: 'pen' },
  { tool: 'line', icon: 'line' },
  { tool: 'arrow', icon: 'arrow' },
  { tool: 'circle', icon: 'circle' },
  { tool: 'angle', icon: 'angle' },
];

export default function ThreadViewer() {
  const { id, t } = useLocalSearchParams<{ id: string; t?: string }>();
  const share = useShare(id);
  if (share.loading && !share.detail) return <Loading />;
  if (!share.detail) {
    return (
      <Screen>
        <Notice tone="warn">{share.gone ? s15.revoked : common.networkError}</Notice>
      </Screen>
    );
  }
  const initialT = t != null && t !== '' ? Number(t) : null;
  if (share.detail.kind === 'rally') return <RallyStillViewer key={share.detail.id} share={share} initialT={initialT} />;
  return <Body key={share.detail.id} share={share} initialT={initialT} />;
}

function Body({ share, initialT }: { share: ReturnType<typeof useShare>; initialT: number | null }) {
  const detail = share.detail as SwingShareDetail;
  const { api, role, canCoach, writeBlock } = useApp();
  const { height } = useWindowDimensions();
  const { track, result } = detail;
  // 共有で間引いたトラックでもずれないよう、結果のコマ番号を時刻から引き直す（qa D7）
  const onTrack = useMemo(() => resultOnTrack(result, track), [result, track]);
  const total = track.frames.length;
  const isCoach = role === 'staff';
  const [frame, setFrame] = useState(() => (initialT != null ? frameAtTime(track, initialT) : onTrack.phases.impactFrame));
  const [drawing, setDrawing] = useState(false);
  const [tool, setTool] = useState<DrawTool>('free');
  const [pen, setPen] = useState<PenColor>('magenta');
  const [pending, setPending] = useState<PendingShape[]>([]);
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const markers = useMemo(() => attentionMarkers(onTrack), [onTrack]);

  const timeOf = (f: number) => track.frames[f]?.t ?? 0;
  const halfFrame = 0.5 / Math.max(1, track.fps);
  const nowT = timeOf(frame);
  // 静止画：このコマの時刻に近いものがあれば重ねる
  const still = detail.stills.find((s) => Math.abs(s.t - nowT) <= halfFrame * 2);
  // このコマに付いた書き込み
  const saved: Drawing[] = detail.comments
    .filter((c) => !c.deleted && c.drawing && c.t != null && Math.abs(c.t - nowT) <= halfFrame * 2)
    .map((c) => c.drawing!);
  const drawings = [...saved, ...pending.map((p) => ({ color: p.color, strokes: p.strokes }))];

  const go = (f: number) => {
    if (drawing && pending.length) return; // 書きかけのときはコマを動かさない
    setFrame(Math.min(total - 1, Math.max(0, f)));
  };
  const prev = neighborMarker(markers, frame, -1);
  const next = neighborMarker(markers, frame, 1);

  const save = async () => {
    const items = splitByColor(pending);
    if (!items.length) return;
    setBusy(true);
    try {
      const body = (memo.trim() || missing.s15.drawingSaved).slice(0, MAX_COMMENT);
      // 1つのコメントに1色（契約の形）。最初のコメントにメモを付ける
      for (let i = 0; i < items.length; i++) {
        await api.postComment(detail.id, { body: i === 0 ? body : missing.s15.drawingSaved, t: nowT, drawing: items[i] });
      }
      setPending([]);
      setMemo('');
      setDrawing(false);
      await share.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'consent_required') notify(s13.errors.receiveOff);
      else notify(apiErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: s10.title, headerStyle: { backgroundColor: colors.videoBg }, headerTintColor: colors.inkInverse }} />
      <ScrollView style={{ flex: 1, backgroundColor: colors.videoBg }} contentContainerStyle={{ padding: spacing.md, gap: spacing.md }} scrollEnabled={!drawing}>
        <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{s10.sharedOnly}</Text>
        <FrameStage
          aspect={track.width && track.height ? track.width / track.height : 9 / 16}
          maxHeight={height * 0.55}
          mode={still ? 'overlay' : 'skeleton'}
          stillUri={still ? `data:image/jpeg;base64,${still.jpegBase64}` : null}
          frame={track.frames[frame]}
          hand={detail.hand}
          drawings={drawings}
          missingText={frameIsMissing(track.frames[frame]) ? s10.frameMissing : null}
        >
          {drawing ? ({ w, h }) => <DrawPad w={w} h={h} tool={tool} color={pen} onAdd={(s) => setPending((p) => [...p, s])} /> : undefined}
        </FrameStage>

        {!drawing ? (
          <>
            <Scrubber frameCount={total} frame={frame} onFrame={go} phases={onTrack.phases} markers={markers} timeOf={timeOf} />
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.sm }}>
              <StageButton icon="chevronL" label={s10.prevMarker} disabled={prev == null} onPress={() => prev != null && go(prev)} />
              <StageButton icon="stepBack" label={common.back} disabled={frame <= 0} onPress={() => go(frame - 1)} />
              <StageButton icon="stepFwd" label={common.next} disabled={frame >= total - 1} onPress={() => go(frame + 1)} />
              <StageButton icon="chevronR" label={s10.nextMarker} disabled={next == null} onPress={() => next != null && go(next)} />
            </View>
            {canCommentOnFrame(writeBlock) ? (
              <Button
                kind="secondary"
                title={s10.commentHere}
                onPress={() => router.replace({ pathname: '/thread/[id]', params: { id: detail.id, t: String(nowT) } })}
              />
            ) : null}
            {isCoach && canCoach ? <Button title={missing.s15.openDraw} onPress={() => setDrawing(true)} /> : null}
          </>
        ) : (
          <View style={{ gap: spacing.md }}>
            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              {TOOLS.map((x) => (
                <StageButton key={x.tool} icon={x.icon} label={s15.draw[x.tool]} active={tool === x.tool} onPress={() => setTool(x.tool)} />
              ))}
              <StageButton icon="undo" label={s15.draw.undo} disabled={!pending.length} onPress={() => setPending((p) => p.slice(0, -1))} />
            </View>
            {tool === 'angle' ? <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{s15.draw.angleHelp}</Text> : null}
            <PenPicker value={pen} onChange={setPen} label={s15.draw.color} />
            <Text style={[typography.label, { color: colors.inkInverse }]}>{s15.draw.memos}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
              {coachMemos.map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setMemo(m)}
                  accessibilityRole="button"
                  style={{
                    minHeight: 36,
                    justifyContent: 'center',
                    paddingHorizontal: spacing.md,
                    borderRadius: radius.pill,
                    backgroundColor: memo === m ? colors.inkInverse : colors.videoControl,
                  }}
                >
                  <Text style={[typography.caption, { color: memo === m ? colors.videoBg : colors.inkInverse }]}>{m}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={memo}
              onChangeText={(v) => setMemo(v.slice(0, MAX_COMMENT))}
              placeholder={s15.inputPlaceholder}
              placeholderTextColor={colors.videoInkMuted}
              multiline
              accessibilityLabel={s15.inputPlaceholder}
              style={[typography.body, { color: colors.inkInverse, minHeight: 64, borderWidth: 1, borderColor: colors.scrubTrack, borderRadius: radius.md, padding: spacing.md }]}
            />
            <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{s15.coachHint}</Text>
            <Button title={s15.draw.save} onPress={save} busy={busy} disabled={!pending.length} />
            <Button
              kind="secondary"
              title={s15.draw.discard}
              onPress={() => {
                setPending([]);
                setDrawing(false);
              }}
            />
          </View>
        )}
        {share.offline ? <Notice tone="warn">{common.offlineNote}</Notice> : null}
      </ScrollView>
    </>
  );
}
