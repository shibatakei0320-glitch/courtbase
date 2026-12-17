/**
 * S28 のビューア（ラリー）：共有された静止画（HUD なし・動画は共有されない）を1枚ずつ見る。
 * コーチは静止画に書き込み（手書き・線・矢印・円・角度）をしてコメントとして送る。
 * ペンはマゼンタとライムだけ（軌跡の水色とシアンのペンが紛れるため：design-system 8.3、theme.rallyHud.coachPenIds）。
 */
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { Drawing, PenColor, RallyShareDetail } from '@/api/types';
import { notify } from '@/components/confirm';
import { DrawPad, FrameStage, PenPicker, StageButton, type PendingShape } from '@/components/frameStage';
import type { IconName } from '@/components/icons';
import { Button } from '@/components/ui';
import { coachMemos, rally as copy, s10, s13, s15 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { apiErrorText } from '@/lib/apiErrors';
import { splitByColor, type DrawTool } from '@/lib/drawing';
import { clock, shotAtTime, shotChip } from '@/lib/rallyView';
import { MAX_COMMENT } from '@/lib/share';
import { useApp } from '@/state/app';
import type { useShare } from '@/state/useShare';
import { colors, radius, rallyHud, spacing, typography } from '@/theme';

import { rallyShotsOf } from './rallyThread';

const TOOLS: { tool: DrawTool; icon: IconName }[] = [
  { tool: 'free', icon: 'pen' },
  { tool: 'line', icon: 'line' },
  { tool: 'arrow', icon: 'arrow' },
  { tool: 'circle', icon: 'circle' },
  { tool: 'angle', icon: 'angle' },
];

export function RallyStillViewer({ share, initialT }: { share: ReturnType<typeof useShare>; initialT: number | null }) {
  const detail = share.detail as RallyShareDetail;
  const { api, role, canCoach } = useApp();
  const { height } = useWindowDimensions();
  const stills = detail.stills;
  const shots = rallyShotsOf(detail);
  const [idx, setIdx] = useState(() => Math.max(0, initialT != null ? stills.findIndex((s) => Math.abs(s.t - initialT) < 0.05) : 0));
  const [drawing, setDrawing] = useState(false);
  const [tool, setTool] = useState<DrawTool>('free');
  const [pen, setPen] = useState<PenColor>(rallyHud.coachPenIds[0]);
  const [pending, setPending] = useState<PendingShape[]>([]);
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const still = stills[idx];
  const nowT = still?.t ?? 0;
  const near = shotAtTime(shots, nowT) ?? [...shots].reverse().find((s) => s.t <= nowT + 0.01) ?? null;
  const saved: Drawing[] = detail.comments.filter((c) => !c.deleted && c.drawing && c.t != null && Math.abs(c.t - nowT) < 0.05).map((c) => c.drawing!);
  const drawings = [...saved, ...pending.map((p) => ({ color: p.color, strokes: p.strokes }))];

  const save = async () => {
    const items = splitByColor(pending);
    if (!items.length) return;
    setBusy(true);
    try {
      const body = (memo.trim() || missing.s15.drawingSaved).slice(0, MAX_COMMENT);
      for (let i = 0; i < items.length; i++) await api.postComment(detail.id, { body: i === 0 ? body : missing.s15.drawingSaved, t: nowT, drawing: items[i] });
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
      <Stack.Screen options={{ title: copy.s27.items.stills, headerStyle: { backgroundColor: colors.videoBg }, headerTintColor: colors.inkInverse }} />
      <ScrollView style={{ flex: 1, backgroundColor: colors.videoBg }} contentContainerStyle={{ padding: spacing.md, gap: spacing.md }} scrollEnabled={!drawing}>
        <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{copy.s28.noVideo}</Text>
        {still ? (
          <FrameStage aspect={16 / 9} maxHeight={height * 0.5} mode="overlay" stillUri={`data:image/jpeg;base64,${still.jpegBase64}`} frame={undefined} hand={detail.hand} drawings={drawings}>
            {drawing ? ({ w, h }) => <DrawPad w={w} h={h} tool={tool} color={pen} onAdd={(s) => setPending((p) => [...p, s])} /> : undefined}
          </FrameStage>
        ) : (
          <Text style={[typography.body, { color: colors.inkInverse }]}>{copy.s28.noStills}</Text>
        )}
        {still ? <Text style={[typography.label, { color: colors.inkInverse }]}>{`${clock(nowT)}${near ? `・${shotChip(near)}` : ''}`}</Text> : null}
        {!drawing ? (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.sm }}>
              <StageButton icon="chevronL" label={s10.prevMarker} disabled={idx <= 0} onPress={() => setIdx(idx - 1)} />
              <StageButton icon="chevronR" label={s10.nextMarker} disabled={idx >= stills.length - 1} onPress={() => setIdx(idx + 1)} />
            </View>
            {role === 'staff' && canCoach && still ? <Button title={missing.s15.openDraw} onPress={() => setDrawing(true)} /> : null}
          </>
        ) : (
          <View style={{ gap: spacing.md }}>
            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              {TOOLS.map((x) => (
                <StageButton key={x.tool} icon={x.icon} label={s15.draw[x.tool]} active={tool === x.tool} onPress={() => setTool(x.tool)} />
              ))}
              <StageButton icon="undo" label={s15.draw.undo} disabled={!pending.length} onPress={() => setPending((p) => p.slice(0, -1))} />
            </View>
            <PenPicker value={pen} onChange={setPen} label={s15.draw.color} allowed={rallyHud.coachPenIds} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
              {coachMemos.map((m) => (
                <Pressable key={m} onPress={() => setMemo(m)} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: memo === m ? colors.inkInverse : colors.videoControl }}>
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
            <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{copy.s28.coachHint}</Text>
            <Button title={s15.draw.save} onPress={save} busy={busy} disabled={!pending.length} />
            <Button kind="secondary" title={s15.draw.discard} onPress={() => { setPending([]); setDrawing(false); }} />
          </View>
        )}
      </ScrollView>
    </>
  );
}
