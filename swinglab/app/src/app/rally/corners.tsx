/**
 * S23 コートの四隅をタップ（予備の手段）。自動検出に失敗したとき（または「線がずれている」）だけ開く。
 * 4点（手前左→手前右→奥右→奥左）をタップ → 線を重ねて確かめる →「この線で分析する」。点はドラッグで直せる。
 * 続きは WebView を動かさず、保持しているフレームから計算し直す（最初からやり直さない）。
 * 指で押さえている間は、指の少し上に拡大鏡（同じコマを LENS_ZOOM 倍）を出す。拡大鏡は2つ目のプレーヤーで同じ時刻を映す
 * （同じプレーヤーを2つの画面に出せない機種があるため）。
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';

import { notify } from '@/components/confirm';
import { fitBox } from '@/components/frameStage';
import { Button, Notice } from '@/components/ui';
import { fmt, rally } from '@/copy/ja';
import { seekTo } from '@/lib/player';
import { cornersShapeOk, doublesToSingles } from '@/lib/rallyView';
import type { CourtCorners } from '@/rally';
import { useApp } from '@/state/app';
import { computeRally, saveRallyResult } from '@/state/rallyFinish';
import { rallyDraft, rallyRun } from '@/state/rallyRun';
import { colors, radius, rallyHud, spacing, typography } from '@/theme';
import { RallyGate } from '@/components/rallyGate';

const c = rally.s23;
type P = { x: number; y: number };
/** 拡大鏡の直径（px）と倍率 */
const LENS = 124;
const LENS_ZOOM = 3;

export default function RallyCorners() {
  return (
    <RallyGate>
      <RallyCornersScreen />
    </RallyGate>
  );
}

function RallyCornersScreen() {
  const params = useLocalSearchParams<{ video?: string }>();
  const { role, bumpData } = useApp();
  const run = rallyRun.get();
  const draft = run?.draft ?? rallyDraft.get();
  const uri = run?.clipUri ?? draft?.videoUri ?? params.video ?? null;
  const aspect = draft && draft.width && draft.height ? draft.width / draft.height : 16 / 9;
  const player = useVideoPlayer(uri, (p) => {
    p.muted = true;
    p.loop = false;
  });
  const lensPlayer = useVideoPlayer(uri, (p) => {
    p.muted = true;
    p.loop = false;
  });
  const [outerW, setOuterW] = useState(0);
  const { w, h } = fitBox(aspect, outerW, 460);
  const [pts, setPts] = useState<P[]>([]);
  const [drag, setDrag] = useState<number | null>(null);
  const [finger, setFinger] = useState<P | null>(null);
  const [doubles, setDoubles] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [frameT, setFrameT] = useState(0);
  const frameRef = useRef(0);
  useEffect(() => {
    const subs = [player, lensPlayer].map((pl) =>
      pl.addListener('sourceLoad', () => {
        pl.pause();
        seekTo(pl, (draft?.range.start ?? 0) + 0.1 + frameRef.current);
      }),
    );
    return () => subs.forEach((s) => s.remove());
  }, [draft?.range.start, player, lensPlayer]);

  const norm = (e: GestureResponderEvent): P => ({
    x: Math.max(0, Math.min(1, e.nativeEvent.locationX / Math.max(1, w))),
    y: Math.max(0, Math.min(1, e.nativeEvent.locationY / Math.max(1, h))),
  });
  const grant = (e: GestureResponderEvent) => {
    const p = norm(e);
    setError(null);
    const near = pts.findIndex((q) => Math.hypot((q.x - p.x) * w, (q.y - p.y) * h) < 26);
    if (near >= 0) setDrag(near);
    else if (pts.length < 4) {
      setPts((cur) => [...cur, p]);
      setDrag(pts.length);
    }
    setFinger(p);
  };
  const move = (e: GestureResponderEvent) => {
    if (drag == null) return;
    const p = norm(e);
    setFinger(p);
    setPts((cur) => cur.map((q, i) => (i === drag ? p : q)));
  };
  const release = () => {
    setDrag(null);
    setFinger(null);
  };

  const confirm = async () => {
    const singles = doubles ? doublesToSingles(pts) : pts;
    if (!cornersShapeOk(singles)) return setError(c.errors.badShape);
    const [nl, nr, fr, fl] = singles;
    const corners: CourtCorners = { nearLeft: nl, nearRight: nr, farRight: fr, farLeft: fl };
    const cur = rallyRun.get();
    if (!cur?.frames) {
      notify(rally.s22.errors.failed.body);
      return;
    }
    setBusy(true);
    try {
      rallyRun.patch({ manualCorners: corners });
      const next = rallyRun.get()!;
      const { result, outcome } = computeRally(next);
      if (!outcome.ok) {
        if (outcome.code === 'courtNotFound') return setError(c.errors.badShape);
        return setError(rally.s22.errors[outcome.code].body);
      }
      const rec = await saveRallyResult(next, result, role);
      rallyRun.set(null);
      rallyDraft.set(null);
      bumpData();
      router.replace({ pathname: '/rally/[id]', params: { id: rec.id } });
    } finally {
      setBusy(false);
    }
  };

  const pickFrame = () => {
    const len = Math.max(1, (draft?.range.end ?? 0) - (draft?.range.start ?? 0));
    const t = (frameT + 3) % len;
    setFrameT(t);
    frameRef.current = t - 0.1;
    seekTo(player, (draft?.range.start ?? 0) + t);
    seekTo(lensPlayer, (draft?.range.start ?? 0) + t);
  };
  const next = pts.length;
  const px = (p: P) => ({ x: p.x * w, y: p.y * h });
  return (
    <>
      <Stack.Screen options={{ title: c.title, headerStyle: { backgroundColor: colors.videoBg }, headerTintColor: colors.inkInverse }} />
      <ScrollView style={{ flex: 1, backgroundColor: colors.videoBg }} contentContainerStyle={{ padding: spacing.md, gap: spacing.md }} scrollEnabled={drag == null}>
        <Text style={[typography.body, { color: colors.inkInverse }]}>{c.lead}</Text>
        <View onLayout={(e) => setOuterW(e.nativeEvent.layout.width)} style={{ alignItems: 'center' }}>
          {w > 0 ? (
            <View style={{ width: w, height: h, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000' }}>
              {uri ? <VideoView player={player} nativeControls={false} contentFit="contain" style={{ position: 'absolute', width: w, height: h }} /> : null}
              <View
                style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderGrant={grant}
                onResponderMove={move}
                onResponderRelease={release}
                onResponderTerminate={release}
              >
                <Svg width={w} height={h} pointerEvents="none">
                  {pts.length === 4 ? (
                    <Polygon points={pts.map((p) => `${px(p).x},${px(p).y}`).join(' ')} fill="rgba(79,216,232,0.15)" stroke={rallyHud.accent} strokeWidth={3} />
                  ) : (
                    pts.slice(1).map((p, i) => <Line key={i} x1={px(pts[i]).x} y1={px(pts[i]).y} x2={px(p).x} y2={px(p).y} stroke={rallyHud.accent} strokeWidth={3} />)
                  )}
                  {pts.map((p, i) => (
                    <Circle key={i} cx={px(p).x} cy={px(p).y} r={14} fill="rgba(14,27,42,0.8)" stroke={rallyHud.accent} strokeWidth={3} />
                  ))}
                  {pts.map((p, i) => (
                    <SvgText key={`t${i}`} x={px(p).x} y={px(p).y + 5} fontSize={14} fontWeight="800" fill="#FFFFFF" textAnchor="middle">
                      {String(i + 1)}
                    </SvgText>
                  ))}
                </Svg>
                {uri ? <Lens player={lensPlayer} finger={finger} pts={pts} w={w} h={h} /> : null}
              </View>
            </View>
          ) : null}
        </View>
        <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{c.dragHint}</Text>
        <View style={{ gap: spacing.xs }}>
          {c.corners.map((label, i) => {
            const done = i < next;
            const isNext = i === next;
            return (
              <View
                key={label}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: spacing.sm,
                  minHeight: 44,
                  paddingHorizontal: spacing.md,
                  borderRadius: radius.md,
                  borderWidth: isNext ? 2 : 1,
                  borderStyle: isNext ? 'dashed' : 'solid',
                  borderColor: isNext ? rallyHud.ballCurrent : colors.scrubTrack,
                }}
              >
                <Text style={[typography.subheading, { color: done ? rallyHud.accent : colors.inkInverse, width: 24 }]}>{i + 1}</Text>
                <Text style={[typography.body, { color: colors.inkInverse, flex: 1 }]}>{label}</Text>
                <Text style={[typography.caption, { color: isNext ? rallyHud.ballCurrent : colors.videoInkMuted }]}>{done ? c.stepDone : isNext ? c.stepNext : ''}</Text>
              </View>
            );
          })}
          {next < 4 ? <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{fmt(c.remaining, { count: 4 - next })}</Text> : <Text style={[typography.bodySmall, { color: colors.inkInverse }]}>{c.confirmLead}</Text>}
        </View>
        {error ? <Notice tone="alert">{error}</Notice> : null}
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Button kind="secondary" title={c.undo} disabled={!pts.length} onPress={() => setPts((p) => p.slice(0, -1))} />
          </View>
          <View style={{ flex: 1 }}>
            <Button kind="secondary" title={c.redo} disabled={!pts.length} onPress={() => setPts([])} />
          </View>
        </View>
        <Button title={c.confirm} disabled={pts.length < 4} busy={busy} onPress={confirm} />
        <Button kind="secondary" title={c.pickFrame} onPress={pickFrame} />
        <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{c.resumeNote}</Text>
        <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{c.doubles}</Text>
        <Button kind="secondary" title={doubles ? c.singlesSwitch : c.doublesSwitch} onPress={() => setDoubles((d) => !d)} />
        <Button kind="link" title={c.toGuide} onPress={() => router.push({ pathname: '/rally/guide', params: { focus: 'wholeCourt' } })} />
      </ScrollView>
    </>
  );
}

/**
 * 拡大鏡：指の少し上（上が足りなければ横）に、指の下を LENS_ZOOM 倍にして映す。打った点と線も同じ倍率で重ね、
 * 中心の十字が指の位置。動画は読み込んだままにしておくため、指を離している間も隠して置いておく。
 */
function Lens({ player, finger, pts, w, h }: { player: VideoPlayer; finger: P | null; pts: P[]; w: number; h: number }) {
  const R = LENS / 2;
  const fx = (finger?.x ?? 0.5) * w;
  const fy = (finger?.y ?? 0.5) * h;
  // 置き場所：指の上 → 上が足りなければ指の左右の空いている側
  let cx = Math.max(R, Math.min(w - R, fx));
  let cy = fy - R - 28;
  if (cy < R) {
    cy = Math.max(R, Math.min(h - R, fy));
    cx = fx > w / 2 ? fx - R - 28 : fx + R + 28;
  }
  const Z = LENS_ZOOM;
  const zp = (p: P) => ({ x: p.x * w * Z, y: p.y * h * Z });
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: cx - R,
        top: cy - R,
        width: LENS,
        height: LENS,
        borderRadius: R,
        overflow: 'hidden',
        borderWidth: 3,
        borderColor: '#FFFFFF',
        backgroundColor: '#000',
        opacity: finger ? 1 : 0,
      }}
    >
      <View style={{ position: 'absolute', left: R - 3 - fx * Z, top: R - 3 - fy * Z, width: w * Z, height: h * Z }}>
        <VideoView player={player} nativeControls={false} contentFit="contain" surfaceType="textureView" style={{ position: 'absolute', width: w * Z, height: h * Z }} />
        <Svg width={w * Z} height={h * Z} style={{ position: 'absolute' }}>
          {pts.slice(1).map((p, i) => (
            <Line key={i} x1={zp(pts[i]).x} y1={zp(pts[i]).y} x2={zp(p).x} y2={zp(p).y} stroke={rallyHud.accent} strokeWidth={2} />
          ))}
          {pts.length === 4 ? <Line x1={zp(pts[3]).x} y1={zp(pts[3]).y} x2={zp(pts[0]).x} y2={zp(pts[0]).y} stroke={rallyHud.accent} strokeWidth={2} /> : null}
        </Svg>
      </View>
      <Svg width={LENS} height={LENS} style={{ position: 'absolute', left: -3, top: -3 }}>
        <Line x1={R - 16} y1={R} x2={R - 4} y2={R} stroke={rallyHud.ballCurrent} strokeWidth={2} />
        <Line x1={R + 4} y1={R} x2={R + 16} y2={R} stroke={rallyHud.ballCurrent} strokeWidth={2} />
        <Line x1={R} y1={R - 16} x2={R} y2={R - 4} stroke={rallyHud.ballCurrent} strokeWidth={2} />
        <Line x1={R} y1={R + 4} x2={R} y2={R + 16} stroke={rallyHud.ballCurrent} strokeWidth={2} />
        <Circle cx={R} cy={R} r={1.5} fill={rallyHud.ballCurrent} />
      </Svg>
    </View>
  );
}
