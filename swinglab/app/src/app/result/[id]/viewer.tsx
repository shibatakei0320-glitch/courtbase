/**
 * S10 コマ送りビューア：動画（expo-video）に骨格（react-native-svg）を重ねる。
 * 注目場面マーカー・打球の黄色い線・コマ送り・スロー再生。?fix=1 で打つ瞬間を手で直す。
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer } from 'expo-video';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { analyzeSwing } from '@/analysis';
import { defaultRules } from '@/analysis/defaultRules';
import { notify } from '@/components/confirm';
import { FrameStage, Scrubber, StageButton, type StageMode } from '@/components/frameStage';
import { Button, Loading, Notice, Segmented, VerdictBadge } from '@/components/ui';
import { fmt, s10 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { formatSec } from '@/lib/format';
import { seekTo, setRate, setupPlayer } from '@/lib/player';
import { attentionMarkers, neighborMarker } from '@/lib/markers';
import { allJudgements, confidenceTier, displayLevel, ruleTitle } from '@/lib/present';
import { frameAtTime, frameIsMissing } from '@/lib/track';
import { useRecord } from '@/state/useRecord';
import { countsOf } from '@/storage/analyses';
import { fileExists } from '@/storage/kv';
import { colors, spacing, typography } from '@/theme';

const SPEEDS = [0.125, 0.25, 0.5, 1] as const;
const SPEED_LABEL: Record<(typeof SPEEDS)[number], string> = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2', 1: '1' };

export default function Viewer() {
  const params = useLocalSearchParams<{ id: string; frame?: string; fix?: string }>();
  const { record, loading, update } = useRecord(params.id);
  if (loading || !record) return <Loading />;
  return <ViewerBody key={record.id} record={record} update={update} initialFrame={params.frame} fixMode={params.fix === '1'} />;
}

function ViewerBody({
  record,
  update,
  initialFrame,
  fixMode,
}: {
  record: NonNullable<ReturnType<typeof useRecord>['record']>;
  update: ReturnType<typeof useRecord>['update'];
  initialFrame?: string;
  fixMode: boolean;
}) {
  const { height } = useWindowDimensions();
  const { track, result, trim } = record;
  const total = track.frames.length;
  const [hasVideo] = useState(() => fileExists(record.videoUri));
  const [mode, setMode] = useState<StageMode>(hasVideo ? 'overlay' : 'skeleton');
  const [frame, setFrame] = useState(() => {
    const f = Number(initialFrame);
    return Number.isFinite(f) && f >= 0 && f < total ? f : fixMode ? result.phases.impactFrame : 0;
  });
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(0.25);
  const [busy, setBusy] = useState(false);
  const markers = useMemo(() => attentionMarkers(result), [result]);
  const tier = confidenceTier(result);

  const player = useVideoPlayer(hasVideo ? (record.videoUri ?? null) : null, (p) => setupPlayer(p, 1 / 30));

  const timeOf = (f: number) => track.frames[f]?.t ?? 0;

  // 止まっているときは、コマに合わせて動画を動かす
  useEffect(() => {
    if (!hasVideo || playing) return;
    seekTo(player, trim.start + (track.frames[frame]?.t ?? 0));
  }, [frame, hasVideo, playing, player, trim.start, track.frames]);

  // 再生：動画があれば動画の時刻からコマを決める。無ければタイマーでコマを進める
  useEffect(() => {
    if (!playing) {
      if (hasVideo) player.pause();
      return;
    }
    if (hasVideo) {
      setRate(player, speed);
      player.play();
      const sub = player.addListener('timeUpdate', ({ currentTime }) => {
        if (currentTime >= trim.end) {
          player.pause();
          setPlaying(false);
          setFrame(total - 1);
          return;
        }
        setFrame(frameAtTime(track, currentTime - trim.start));
      });
      return () => sub.remove();
    }
    const ms = 1000 / Math.max(1, track.fps * speed);
    const timer = setInterval(() => {
      setFrame((f) => {
        if (f >= total - 1) {
          setPlaying(false);
          return f;
        }
        return f + 1;
      });
    }, ms);
    return () => clearInterval(timer);
  }, [playing, hasVideo, player, speed, track, trim.end, trim.start, total]);

  const go = (f: number) => {
    setPlaying(false);
    setFrame(Math.min(total - 1, Math.max(0, f)));
  };

  const here = result.keyFrames.find((k) => k.frame === frame);
  const hereRules = here ? allJudgements(result).filter((j) => here.ruleIds.includes(j.ruleId)) : [];

  const recompute = async (impactFrame: number | undefined) => {
    setBusy(true);
    try {
      const next = analyzeSwing(track, record.conditions, defaultRules, impactFrame == null ? {} : { impactFrame });
      await update({ ...record, result: next, counts: countsOf(next), confidenceLevel: confidenceTier(next) });
      notify(s10.fixImpactDone);
      router.back();
    } catch {
      notify(missing.s06.failed);
    } finally {
      setBusy(false);
    }
  };

  const prevMarker = neighborMarker(markers, frame, -1);
  const nextMarker = neighborMarker(markers, frame, 1);

  return (
    <>
      <Stack.Screen options={{ title: fixMode ? s10.fixImpact : s10.title, headerStyle: { backgroundColor: colors.videoBg }, headerTintColor: colors.inkInverse }} />
      <ScrollView style={{ flex: 1, backgroundColor: colors.videoBg }} contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}>
        {!hasVideo ? <Notice tone="info">{s10.videoMissing}</Notice> : null}
        <FrameStage
          aspect={track.width && track.height ? track.width / track.height : 9 / 16}
          maxHeight={height * 0.55}
          mode={mode}
          player={hasVideo ? player : null}
          frame={track.frames[frame]}
          hand={record.conditions.hand}
          missingText={mode !== 'video' && frameIsMissing(track.frames[frame]) ? s10.frameMissing : null}
        />
        <Scrubber frameCount={total} frame={frame} onFrame={go} phases={result.phases} markers={markers} timeOf={timeOf} />

        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.sm }}>
          <StageButton icon="chevronL" label={s10.prevMarker} disabled={prevMarker == null} onPress={() => prevMarker != null && go(prevMarker)} />
          <StageButton icon="stepBack" label={fmt(s10.time, { sec: formatSec(timeOf(Math.max(0, frame - 1))) })} disabled={frame <= 0} onPress={() => go(frame - 1)} />
          <StageButton
            big
            icon={playing ? 'pause' : 'play'}
            label={playing ? missing.s10.pause : missing.s10.play}
            onPress={() => {
              if (!playing && frame >= total - 1) setFrame(0);
              setPlaying(!playing);
            }}
          />
          <StageButton icon="stepFwd" label={fmt(s10.time, { sec: formatSec(timeOf(Math.min(total - 1, frame + 1))) })} disabled={frame >= total - 1} onPress={() => go(frame + 1)} />
          <StageButton icon="chevronR" label={s10.nextMarker} disabled={nextMarker == null} onPress={() => nextMarker != null && go(nextMarker)} />
        </View>

        <Segmented
          dark
          value={speed}
          onChange={(v) => setSpeed(v)}
          options={SPEEDS.map((v) => ({ value: v, label: fmt(s10.speed, { rate: SPEED_LABEL[v] }) }))}
        />
        {hasVideo ? (
          <Segmented
            dark
            value={mode}
            onChange={setMode}
            options={(['video', 'overlay', 'skeleton'] as const).map((m) => ({ value: m, label: s10.displayMode[m] }))}
          />
        ) : null}

        {hereRules.length ? (
          <View style={{ gap: spacing.xs }}>
            {hereRules.map((j) => (
              <View key={j.ruleId} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <VerdictBadge level={displayLevel(j.level, tier)} small />
                <Text style={[typography.bodySmall, { color: colors.inkInverse, flex: 1 }]}>{ruleTitle(j.ruleId)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {fixMode ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={[typography.bodySmall, { color: colors.inkInverse }]}>{s10.fixImpactHelp}</Text>
            <Button title={s10.fixImpactConfirm} busy={busy} onPress={() => recompute(frame)} />
            {result.phases.impactSource === 'manual' ? (
              <Button kind="secondary" title={s10.fixImpactReset} disabled={busy} onPress={() => recompute(undefined)} />
            ) : null}
          </View>
        ) : (
          <Button kind="secondary" title={s10.fixImpact} onPress={() => router.setParams({ fix: '1', frame: String(result.phases.impactFrame) })} />
        )}
        <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{s10.landscapeHint}</Text>
      </ScrollView>
    </>
  );
}
