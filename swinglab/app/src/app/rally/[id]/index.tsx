/**
 * ラリー結果（S24 再生＋HUD ／ S25 球ごと ／ S26 まとめ）。動画は加工せず、再生画面の上に HUD を描く（焼き込まない）。
 * HUD の値は再生位置に同期（再生位置の直前の自分の打球）。前の球／次の球、球の番号札、HUD の表示切替、横向きの全画面。
 * ?seq= でその球の打点の少し前から開く（スイング解析・コメントのチップから戻るとき）。?t= は再生位置（秒）。
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View, type GestureResponderEvent, type ScrollViewInstance } from 'react-native';

import { notify } from '@/components/confirm';
import { fitBox, StageButton } from '@/components/frameStage';
import { Icon } from '@/components/icons';
import { CourtLinesLayer, HudBottom, HudTop, HudVideoLayer } from '@/components/rallyHud';
import { RallyGate, RallyTrialNote } from '@/components/rallyGate';
import { RallyQualityNotice, RallySummaryPanel, ShotList, speedHelpText } from '@/components/rallyPanels';
import { Button, Loading, Meta, Notice, Screen, Segmented } from '@/components/ui';
import { WriteBlockedNote } from '@/components/writeBlock';
import { common, fmt, rally as copy } from '@/copy/ja';
import { rallyShareAllowed } from '@/lib/features';
import { formatClock, formatDateTime, formatMonthDay } from '@/lib/format';
import { seekTo, setRate, setupPlayer } from '@/lib/player';
import { cameraFollowed, clock, cutInfo, hudAt, jumpTimeOf, neighborShot, overlayAt, swingClipRange, type Overlay } from '@/lib/rallyView';
import type { Shot } from '@/rally';
import { useApp } from '@/state/app';
import { useRally } from '@/state/useRally';
import { fileExists } from '@/storage/kv';
import type { RallyRecord } from '@/storage/rally';
import { colors, radius, rallyHud as H, spacing, typography } from '@/theme';

type Tab = 'play' | 'list' | 'summary';
type Display = 'all' | 'topOnly' | 'videoOnly';
const RATES = [0.25, 0.5, 1] as const;
const RATE_LABEL: Record<(typeof RATES)[number], string> = { 0.25: '1/4', 0.5: '1/2', 1: '1' };
const MAX_STILL_CANDIDATES = 6;

export default function RallyResult() {
  return (
    <RallyGate>
      <RallyResultScreen />
    </RallyGate>
  );
}

function RallyResultScreen() {
  const { id, seq, t } = useLocalSearchParams<{ id: string; seq?: string; t?: string }>();
  const { record, loading, update } = useRally(id);
  if (loading) return <Loading />;
  if (!record) {
    return (
      <Screen>
        <Notice tone="warn">{common.networkError}</Notice>
      </Screen>
    );
  }
  return <Body key={record.id} record={record} update={update} initialSeq={seq ? Number(seq) : null} initialT={t ? Number(t) : null} />;
}

function Body({ record, update, initialSeq, initialT }: { record: RallyRecord; update: (r: RallyRecord) => Promise<void>; initialSeq: number | null; initialT: number | null }) {
  const app = useApp();
  const { width: winW, height: winH } = useWindowDimensions();
  const { video, shots } = record;
  const [hasVideo] = useState(() => fileExists(video.localUri));
  const player = useVideoPlayer(hasVideo ? video.localUri : null, (p) => setupPlayer(p, 1 / 30));
  const startShot = initialSeq != null ? shots.find((s) => s.seq === initialSeq) : null;
  const [t, setT] = useState(startShot ? jumpTimeOf(startShot) : initialT != null && Number.isFinite(initialT) ? Math.max(0, initialT) : 0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRateState] = useState<(typeof RATES)[number]>(1);
  const [tab, setTab] = useState<Tab>('play');
  const [display, setDisplay] = useState<Display>('all');
  const [scope, setScope] = useState<'self' | 'all'>('self');
  const [landscape, setLandscape] = useState(false);
  const [help, setHelp] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const span = Math.max(0.1, video.range.end - video.range.start);
  const fps = record.fps || 30;
  const model = useMemo(() => hudAt(record, t), [record, t]);
  // 軌跡・ボール・バウンドの輪は、再生時刻のカメラ（動き・カット）に合わせて写す
  const overlay = useMemo(() => overlayAt(record, model.latest, t), [record, model.latest, t]);
  const cuts = cutInfo(record);

  // 再生中だけ、動画の時刻 → 再生位置（解析範囲の始まりから）。止まっているときの位置は seek() だけで決める
  useEffect(() => {
    if (!hasVideo || !playing) return;
    const sub = player.addListener('timeUpdate', ({ currentTime }) => {
      const rel = currentTime - video.range.start;
      if (rel >= span) {
        player.pause();
        setPlaying(false);
      }
      setT(Math.max(0, Math.min(span, rel)));
    });
    return () => sub.remove();
  }, [hasVideo, player, playing, span, video.range.start]);

  useEffect(() => {
    if (!hasVideo) return;
    if (playing) {
      setRate(player, rate);
      player.play();
    } else player.pause();
  }, [hasVideo, playing, player, rate]);

  // 最初の位置（読み込みの前後どちらでも合わせる）
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  });
  useEffect(() => {
    if (!hasVideo) return;
    seekTo(player, video.range.start + tRef.current);
    const sub = player.addListener('sourceLoad', () => seekTo(player, video.range.start + tRef.current));
    return () => sub.remove();
  }, [hasVideo, player, video.range.start]);

  // 動画が無いときは時刻だけ進める（コート図・帯は動く）
  useEffect(() => {
    if (hasVideo || !playing) return;
    const timer = setInterval(() => {
      setT((x) => {
        const n = x + (1 / 15) * rate;
        if (n >= span) {
          setPlaying(false);
          return span;
        }
        return n;
      });
    }, 1000 / 15);
    return () => clearInterval(timer);
  }, [hasVideo, playing, rate, span]);

  const seek = (rel: number) => {
    const x = Math.max(0, Math.min(span, rel));
    setT(x);
    if (hasVideo) seekTo(player, video.range.start + x);
  };
  const goShot = (s: Shot) => {
    setPlaying(false);
    seek(jumpTimeOf(s));
    setTab('play');
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };
  const goSeq = (seqNo: number) => {
    const s = shots.find((x) => x.seq === seqNo);
    if (s) goShot(s);
  };
  const prev = neighborShot(shots, t, -1, scope);
  const next = neighborShot(shots, t, 1, scope);

  const seeForm = (s: Shot | null) => {
    if (!s || s.by !== 'self') return notify(copy.toSwing.opponentNotAvailable);
    if (!hasVideo || !video.localUri) return notify(copy.s24.videoMissing);
    const trim = swingClipRange(s.t, video.range.start, video.duration);
    app.setDraft({
      videoUri: video.localUri,
      duration: video.duration,
      width: video.width,
      height: video.height,
      trim,
      fpsChoice: video.fps >= 50 ? 60 : 30,
      subject: record.subject,
      fromRally: { rallyId: record.id, shotSeq: s.seq, playerShotNo: s.playerShotNo ?? 0, recordedAt: record.recordedAt, stroke: s.type, hand: record.hand },
    });
    router.push('/new/conditions');
  };

  const saveStill = async () => {
    if (record.stillCandidates.length >= MAX_STILL_CANDIDATES) return notify(fmt(copy.s24.stillMax, { max: MAX_STILL_CANDIDATES }));
    const tt = Math.round(t * 1000) / 1000;
    if (record.stillCandidates.some((c) => Math.abs(c.t - tt) < 0.01)) return notify(copy.s24.stillSaved);
    await update({ ...record, stillCandidates: [...record.stillCandidates, { t: tt }] });
    notify(copy.s24.stillSaved);
  };

  const share = () => router.push({ pathname: '/rally/[id]/share', params: { id: record.id } });
  const toGuide = () => router.push('/rally/guide');
  // 試験中（lib/features.ts）：スタッフから会員への送付だけ。会員に開けたら会員→コーチも
  const canShare = rallyShareAllowed(app.role);
  const selfShots = shots.filter((s) => s.by === 'self');
  const latestSelf = model.latest && model.latest.by === 'self' ? model.latest : null;

  const subtitle = `${formatDateTime(record.recordedAt)} · ${clock(span)} · ${video.fps}fps`;
  const aspect = video.width && video.height ? video.width / video.height : 16 / 9;
  const tallVideo = aspect < 1;

  return (
    <>
      <Stack.Screen options={{ title: copy.name, headerRight: canShare ? () => <HeaderShare onPress={share} /> : undefined }} />
      <ScrollView ref={scrollRef} style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: spacing.md, gap: spacing.md, paddingBottom: 40 }}>
        <View style={{ gap: 6 }}>
          <Meta>{subtitle}</Meta>
          <View style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
            <Pill text={`${video.fps}fps`} />
            <Pill text={record.court.source === 'manual' ? copy.s23.manualTag : copy.s26.conditions.courtAuto} />
            {cameraFollowed(record) ? <Pill text={copy.s26.conditions.cameraFollowed} /> : null}
            {record.court.excludedRanges.length ? <Pill text={fmt(copy.s22.cameraMovedExcluded, { start: clock(record.court.excludedRanges[0].start), end: clock(record.court.excludedRanges[0].end) })} /> : null}
          </View>
        </View>

        <RallyTrialNote />
        {!hasVideo ? <Notice tone="warn">{copy.s24.videoMissing}</Notice> : null}
        {cuts ? <Meta>{fmt(copy.s24.cutNote, { at: cuts.starts.map(clock).join('、') })}</Meta> : null}

        {!landscape ? (
          <View style={{ backgroundColor: H.band, marginHorizontal: -spacing.md, overflow: 'hidden' }}>
            {display !== 'videoOnly' && !tallVideo ? <HudTop model={model} /> : null}
            <VideoStage
              record={record}
              player={hasVideo ? player : null}
              width={winW}
              maxH={tallVideo ? winH * 0.62 : winH * 0.4}
              model={model}
              overlay={overlay}
              display={display}
              overlayBands={tallVideo}
            />
            {display === 'all' && !tallVideo ? <HudBottom model={model} onPressLanding={goSeq} /> : null}
          </View>
        ) : null}

        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'play', label: copy.s24.tabs.play },
            { value: 'list', label: copy.s24.tabs.list },
            { value: 'summary', label: copy.s24.tabs.summary },
          ]}
        />

        {tab === 'play' ? (
          <View style={{ gap: spacing.md }}>
            {/* 再生位置の球が、打った球をうまく見分けられなかったラリーの球：着地点だけ参考と、撮り方の案内 */}
            {model.lowQuality ? <RallyQualityNotice shots={shots} scope="rally" onGuide={toGuide} /> : null}
            <ShotChips shots={selfShots} currentSeq={model.current?.seq ?? null} onPress={goShot} />
            <Scrub t={t} span={span} shots={shots} onSeek={(x) => { setPlaying(false); seek(x); }} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
              <NavBtn left label={copy.s24.prev} disabled={!prev} onPress={() => prev && goShot(prev)} />
              <View style={{ flexDirection: 'row', gap: spacing.xs, alignItems: 'center' }}>
                <StageButton icon="stepBack" label={copy.s24.frameBack} onPress={() => { setPlaying(false); seek(t - 1 / fps); }} />
                <StageButton big icon={playing ? 'pause' : 'play'} label={playing ? copy.s24.pause : copy.s24.play} onPress={() => { if (!playing && t >= span - 0.01) seek(0); setPlaying(!playing); }} />
                <StageButton icon="stepFwd" label={copy.s24.frameStep} onPress={() => { setPlaying(false); seek(t + 1 / fps); }} />
              </View>
              <NavBtn label={copy.s24.next} disabled={!next} onPress={() => next && goShot(next)} />
            </View>
            <Segmented value={scope} onChange={setScope} options={[{ value: 'self', label: copy.s24.jumpScope.self }, { value: 'all', label: copy.s24.jumpScope.all }]} />
            <Segmented value={display} onChange={setDisplay} options={(['all', 'topOnly', 'videoOnly'] as Display[]).map((d) => ({ value: d, label: copy.s24.display[d] }))} />
            <Segmented value={rate} onChange={setRateState} options={RATES.map((r) => ({ value: r, label: fmt(copy.s24.speedRate, { rate: RATE_LABEL[r] }) }))} />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Button kind="secondary" title={copy.s24.saveStill} onPress={saveStill} />
              </View>
              <View style={{ flex: 1 }}>
                <Button kind="secondary" title={copy.s24.landscape} onPress={() => setLandscape(true)} />
              </View>
            </View>
            {!playing && latestSelf ? <Button kind="secondary" title={copy.toSwing.action} onPress={() => seeForm(latestSelf)} /> : null}
            <Pressable accessibilityRole="button" onPress={() => setHelp((h) => !h)} style={{ backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm }}>
              <Text style={[typography.bodySmall, { color: colors.ink }]}>
                {copy.speed.short}
                <Text style={{ color: colors.primary, textDecorationLine: 'underline', fontWeight: '700' }}>{` ${copy.speed.help.title}`}</Text>
              </Text>
              {help ? <Text style={[typography.bodySmall, { color: colors.ink2 }]}>{speedHelpText()}</Text> : null}
              <Text style={[typography.caption, { color: colors.ink2 }]}>{copy.s24.shotNoHelp}</Text>
            </Pressable>
          </View>
        ) : null}

        {tab === 'list' ? <ShotList shots={shots} currentSeq={model.current?.seq ?? null} onPress={goShot} onLongPress={seeForm} cuts={cuts?.starts} /> : null}

        {tab === 'summary' ? (
          <RallySummaryPanel
            summary={record.summary}
            shots={shots}
            onPressShot={goSeq}
            onGuide={toGuide}
            conditions={{
              date: formatMonthDay(record.recordedAt),
              fps: video.fps,
              courtSource: record.court.source,
              engineVersion: record.engineVersion,
              excludedRanges: record.court.excludedRanges,
              cuts: cuts?.starts ?? [],
              cameraFollowed: cameraFollowed(record),
            }}
          />
        ) : null}

        {!canShare ? null : app.writeBlock ? (
          <WriteBlockedNote block={app.writeBlock} action="share" />
        ) : (
          <Button title={app.role === 'staff' ? copy.s26.shareCoach : copy.s26.share} icon={<Icon name="share" color={colors.inkInverse} />} onPress={share} />
        )}
        <Meta>{copy.s24.landscapeHint}</Meta>
      </ScrollView>

      {landscape ? (
        <LandscapePlayer
          record={record}
          player={hasVideo ? player : null}
          model={model}
          overlay={overlay}
          display={display}
          playing={playing}
          onPlay={() => setPlaying(!playing)}
          onPrev={prev ? () => goShot(prev) : undefined}
          onNext={next ? () => goShot(next) : undefined}
          onClose={() => setLandscape(false)}
        />
      ) : null}
    </>
  );
}

function HeaderShare({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={copy.s26.share} onPress={onPress} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="share" color={colors.ink} />
    </Pressable>
  );
}

function Pill({ text }: { text: string }) {
  return (
    <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 }}>
      <Text style={[typography.caption, { color: colors.ink }]}>{text}</Text>
    </View>
  );
}

function NavBtn({ label, onPress, disabled, left }: { label: string; onPress: () => void; disabled?: boolean; left?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52,
        minWidth: 92,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.videoControl,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
      })}
    >
      {left ? <Icon name="chevronL" color={colors.inkInverse} size={20} /> : null}
      <Text style={[typography.label, { color: colors.inkInverse }]}>{label}</Text>
      {!left ? <Icon name="chevronR" color={colors.inkInverse} size={20} /> : null}
    </Pressable>
  );
}

/** 動画＋重ね描き。縦長の動画は帯を動画の上に重ねる（88%） */
function VideoStage({
  record,
  player,
  width,
  maxH,
  model,
  overlay,
  display,
  overlayBands,
}: {
  record: RallyRecord;
  player: VideoPlayer | null;
  width: number;
  maxH: number;
  model: ReturnType<typeof hudAt>;
  overlay: Overlay;
  display: Display;
  overlayBands?: boolean;
}) {
  const aspect = record.video.width && record.video.height ? record.video.width / record.video.height : 16 / 9;
  const { w, h } = fitBox(aspect, width, maxH);
  return (
    <View style={{ width, height: h, alignItems: 'center', backgroundColor: '#000' }}>
      <View style={{ width: w, height: h }}>
        {player ? <VideoView player={player} nativeControls={false} contentFit="contain" style={{ position: 'absolute', width: w, height: h }} /> : <CourtOnly w={w} h={h} overlay={overlay} />}
        {display === 'all' ? <HudVideoLayer w={w} h={h} model={model} overlay={overlay} top={overlayBands ? H.layout.portrait.topBand : 0} /> : null}
        {overlayBands && display !== 'videoOnly' ? (
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
            <HudTop model={model} overlay />
          </View>
        ) : null}
        {overlayBands && display === 'all' ? (
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
            <HudBottom model={model} overlay />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** 動画がないとき：再生時刻のコマのコートの線だけを出す */
function CourtOnly({ w, h, overlay }: { w: number; h: number; overlay: Overlay }) {
  return (
    <View style={{ position: 'absolute', width: w, height: h, backgroundColor: '#11202F' }}>
      <CourtLinesLayer overlay={overlay} w={w} h={h} />
    </View>
  );
}

/** 自分の打球の番号札（球速が出ない球は点線の枠）。タップでその球へ */
function ShotChips({ shots, currentSeq, onPress }: { shots: Shot[]; currentSeq: number | null; onPress: (s: Shot) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
      {shots.map((s) => {
        const cur = s.seq === currentSeq;
        return (
          <Pressable
            key={s.seq}
            accessibilityRole="button"
            accessibilityLabel={s.playerShotNo != null ? fmt(copy.s24.shotNo, { n: s.playerShotNo }) : copy.quality.hudShort}
            onPress={() => onPress(s)}
            hitSlop={8}
            style={{
              minWidth: 36,
              height: 32,
              paddingHorizontal: 8,
              borderRadius: radius.sm,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: cur ? H.accent : colors.videoControl,
              borderWidth: s.speedKmh == null ? 1.5 : 0,
              borderStyle: 'dashed',
              borderColor: colors.inkInverse,
            }}
          >
            <Text style={[typography.label, { color: cur ? H.band : colors.inkInverse, fontVariant: ['tabular-nums'] }]}>{s.playerShotNo ?? (s.lowQuality ? copy.quality.tag : copy.dash)}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** 再生位置のスライダー（打球の位置に目盛り） */
function Scrub({ t, span, shots, onSeek }: { t: number; span: number; shots: Shot[]; onSeek: (t: number) => void }) {
  const [w, setW] = useState(0);
  const at = (e: GestureResponderEvent) => onSeek((e.nativeEvent.locationX / Math.max(1, w)) * span);
  const x = (t / span) * w;
  return (
    <View style={{ gap: 4 }}>
      <View
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={at}
        onResponderMove={at}
        accessibilityRole="adjustable"
        style={{ height: 44, justifyContent: 'center' }}
      >
        <View pointerEvents="none" style={{ height: 8, borderRadius: 4, backgroundColor: colors.scrubTrack }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, width: x, height: 8, borderRadius: 4, backgroundColor: '#A9C4E4' }} />
        {shots.map((s) => (
          <View
            key={s.seq}
            pointerEvents="none"
            style={{ position: 'absolute', left: (s.t / span) * w - 1, top: 12, width: 2, height: 20, backgroundColor: s.by === 'self' ? H.accent : colors.inkMuted }}
          />
        ))}
        <View pointerEvents="none" style={{ position: 'absolute', left: x - 14, width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: colors.scrubTrack }} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[typography.caption, { color: colors.ink2, fontVariant: ['tabular-nums'] }]}>{formatClock(t)}</Text>
        <Text style={[typography.caption, { color: colors.ink2, fontVariant: ['tabular-nums'] }]}>{formatClock(span)}</Text>
      </View>
    </View>
  );
}

/**
 * 横向きの全画面（アプリは縦固定のため、画面を90°回して描く）。帯は動画の上に 88% で重ね、左右は 44 内側。
 * 画面をタップすると操作（前の球・再生・次の球・閉じる）を帯の間に出し、3秒で消す。
 */
function LandscapePlayer({
  record,
  player,
  model,
  overlay,
  display,
  playing,
  onPlay,
  onPrev,
  onNext,
  onClose,
}: {
  record: RallyRecord;
  player: VideoPlayer | null;
  model: ReturnType<typeof hudAt>;
  overlay: Overlay;
  display: Display;
  playing: boolean;
  onPlay: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
}) {
  const { width: W, height: Hh } = useWindowDimensions();
  const rotate = Hh > W;
  const LW = rotate ? Hh : W;
  const LH = rotate ? W : Hh;
  const [controls, setControls] = useState(true);
  useEffect(() => {
    if (!controls) return;
    const tm = setTimeout(() => setControls(false), 3000);
    return () => clearTimeout(tm);
  }, [controls]);
  const aspect = record.video.width && record.video.height ? record.video.width / record.video.height : 16 / 9;
  const { w, h } = fitBox(aspect, LW, LH);
  const inset = H.layout.landscape.sideInset;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
        <Pressable
          onPress={() => setControls(true)}
          style={{ width: LW, height: LH, transform: rotate ? [{ rotate: '90deg' }] : [], alignItems: 'center', justifyContent: 'center' }}
        >
          <View style={{ width: w, height: h }}>
            {player ? <VideoView player={player} nativeControls={false} contentFit="contain" style={{ position: 'absolute', width: w, height: h }} /> : <CourtOnly w={w} h={h} overlay={overlay} />}
            {display === 'all' ? (
              <HudVideoLayer w={w} h={h} model={model} overlay={overlay} top={Math.max(0, H.layout.landscape.topBand - (LH - h) / 2)} bottom={Math.max(0, H.layout.landscape.bottomBand - (LH - h) / 2)} />
            ) : null}
          </View>
          {display !== 'videoOnly' ? (
            <View style={{ position: 'absolute', top: 0, left: inset, right: inset }}>
              <HudTop model={model} overlay landscape />
            </View>
          ) : null}
          {display === 'all' ? (
            <View style={{ position: 'absolute', bottom: 0, left: inset, right: inset }}>
              <HudBottom model={model} overlay landscape />
            </View>
          ) : null}
          {controls ? (
            <View style={{ position: 'absolute', left: inset, right: inset, top: LH / 2 - 32, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.lg }}>
              <NavBtn left label={copy.s24.prev} disabled={!onPrev} onPress={() => onPrev?.()} />
              <StageButton big icon={playing ? 'pause' : 'play'} label={playing ? copy.s24.pause : copy.s24.play} onPress={onPlay} />
              <NavBtn label={copy.s24.next} disabled={!onNext} onPress={() => onNext?.()} />
              <NavBtn label={common.close} onPress={onClose} />
            </View>
          ) : null}
        </Pressable>
      </View>
    </Modal>
  );
}
