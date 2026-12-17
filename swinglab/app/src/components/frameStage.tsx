/**
 * S10・S15 のコマ表示の部品：暗い舞台（動画＋骨格＋書き込み）と、場面つきのスライダー、書き込みの入力。
 * 骨格は「黒の縁取り → 本体」（skeleton.tsx）。動画が無いときは骨格だけを描く。
 */
import { VideoView, type VideoPlayer } from 'expo-video';
import { useState, type ReactNode } from 'react';
import { Image, Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { G, Line, Polyline, Rect } from 'react-native-svg';

import type { Hand, PhaseId, Phases, PoseFrame } from '@/analysis/types';
import type { Drawing, PenColor } from '@/api/types';
import { fmt, phaseLabel, s10 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { shapeToStrokes, type DrawTool, type Pt } from '@/lib/drawing';
import { formatSec } from '@/lib/format';
import { clusterMarkers, type Marker } from '@/lib/markers';
import { coachPenHalo, coachPenHaloWidth, coachPens, coachPenWidth, colors, radius, spacing, touch, typography, verdict } from '@/theme';

import { Icon, type IconName } from './icons';
import { DrawingLayer, SkeletonLayer, type OverlayTag } from './skeleton';
import { num } from './ui';

export type StageMode = 'video' | 'overlay' | 'skeleton';

/** 元の縦横比を保って、幅 maxW・高さ maxH に収める */
export function fitBox(aspect: number, maxW: number, maxH: number) {
  let w = maxW;
  let h = maxW / (aspect || 1);
  if (h > maxH) {
    h = maxH;
    w = maxH * (aspect || 1);
  }
  return { w: Math.max(0, Math.round(w)), h: Math.max(0, Math.round(h)) };
}

export function FrameStage({
  aspect,
  maxHeight,
  mode,
  player,
  stillUri,
  frame,
  hand,
  drawings = [],
  tags = [],
  missingText,
  children,
}: {
  /** 幅/高さ */
  aspect: number;
  maxHeight: number;
  mode: StageMode;
  player?: VideoPlayer | null;
  /** 共有の静止画（data:image/jpeg;base64,...） */
  stillUri?: string | null;
  frame: PoseFrame | undefined;
  hand: Hand;
  drawings?: Drawing[];
  tags?: OverlayTag[];
  missingText?: string | null;
  /** 書き込みの入力など、舞台に重ねるもの（size を受け取る） */
  children?: (size: { w: number; h: number }) => ReactNode;
}) {
  const [outerW, setOuterW] = useState(0);
  const { w, h } = fitBox(aspect, outerW, maxHeight);
  const showVideo = mode !== 'skeleton' && !!player;
  const showSkeleton = mode !== 'video';
  return (
    <View
      onLayout={(e) => setOuterW(e.nativeEvent.layout.width)}
      style={{ backgroundColor: colors.videoBg, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', minHeight: h || 200 }}
    >
      {w > 0 ? (
        <View style={{ width: w, height: h }}>
          {showVideo && player ? (
            <VideoView player={player} nativeControls={false} contentFit="contain" style={{ position: 'absolute', width: w, height: h }} />
          ) : null}
          {!showVideo && stillUri && mode !== 'skeleton' ? (
            <Image source={{ uri: stillUri }} resizeMode="contain" style={{ position: 'absolute', width: w, height: h }} />
          ) : null}
          <Svg width={w} height={h} style={{ position: 'absolute' }} pointerEvents="none">
            {showSkeleton ? <SkeletonLayer frame={frame} hand={hand} width={w} height={h} tags={tags} /> : null}
            <DrawingLayer drawings={drawings} width={w} height={h} />
          </Svg>
          {missingText ? (
            <View style={{ position: 'absolute', left: spacing.sm, right: spacing.sm, bottom: spacing.sm, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: radius.md, padding: spacing.sm }}>
              <Text style={[typography.bodySmall, { color: colors.inkInverse }]}>{missingText}</Text>
            </View>
          ) : null}
          {children?.({ w, h })}
        </View>
      ) : null}
    </View>
  );
}

const PHASE_SHADE: Record<PhaseId, string> = {
  ready: '#3A4450',
  loading: '#46525F',
  acceleration: '#52606E',
  impact: '#5E6D7C',
  follow_through: '#46525F',
};

/** 場面の帯・打球の黄色い線・注目場面のマーカーつきのスライダー */
export function Scrubber({
  frameCount,
  frame,
  onFrame,
  phases,
  markers,
  timeOf,
}: {
  frameCount: number;
  frame: number;
  onFrame: (f: number) => void;
  phases?: Phases | null;
  markers: Marker[];
  timeOf: (f: number) => number;
}) {
  const [w, setW] = useState(0);
  const pad = 14;
  const inner = Math.max(1, w - pad * 2);
  const last = Math.max(1, frameCount - 1);
  const xOf = (f: number) => pad + (f / last) * inner;
  const fromX = (x: number) => Math.round(Math.min(1, Math.max(0, (x - pad) / inner)) * last);
  const move = (e: GestureResponderEvent) => onFrame(fromX(e.nativeEvent.locationX));
  const clusters = clusterMarkers(markers, xOf);
  const H = 56;
  const barY = 30;
  return (
    <View style={{ gap: spacing.xs }}>
      <View
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        style={{ height: H }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={move}
        onResponderMove={move}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={fmt(missing.s10.frameOf, { n: frame + 1, total: frameCount })}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onFrame(Math.min(last, Math.max(0, frame + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
      >
        {w > 0 ? (
          <Svg width={w} height={H} pointerEvents="none">
            <Rect x={pad} y={barY - 4} width={inner} height={8} rx={4} fill={colors.scrubTrack} />
            {(phases?.ranges ?? []).map((r) => (
              <Rect key={r.id} x={xOf(r.startFrame)} y={barY - 4} width={Math.max(2, xOf(r.endFrame) - xOf(r.startFrame))} height={8} fill={PHASE_SHADE[r.id]} />
            ))}
            <Rect x={pad} y={barY - 4} width={Math.max(0, xOf(frame) - pad)} height={8} rx={4} fill={colors.scrubDone} opacity={0.85} />
            {phases ? (
              <G>
                <Line x1={xOf(phases.impactFrame)} y1={barY - 14} x2={xOf(phases.impactFrame)} y2={barY + 14} stroke="#000" strokeWidth={6} />
                <Line x1={xOf(phases.impactFrame)} y1={barY - 14} x2={xOf(phases.impactFrame)} y2={barY + 14} stroke="#FFD400" strokeWidth={3} />
              </G>
            ) : null}
            {clusters.map((c) => {
              const col = verdict[c.level === 'alert' ? 'alert' : 'caution'].onVideo;
              return (
                <G key={c.x}>
                  <Polyline points={`${c.x - 7},${4} ${c.x + 7},${4} ${c.x},${14}`} fill={col} stroke="#000" strokeWidth={1.5} />
                </G>
              );
            })}
            <Rect x={xOf(frame) - 3} y={barY - 12} width={6} height={24} rx={3} fill="#FFFFFF" stroke="#000" strokeWidth={1.5} />
          </Svg>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[typography.caption, num, { color: colors.videoInkMuted }]}>
          {fmt(s10.time, { sec: formatSec(timeOf(frame)) })}
        </Text>
        <Text style={[typography.caption, num, { color: colors.videoInkMuted }]}>{fmt(missing.s10.frameOf, { n: frame + 1, total: frameCount })}</Text>
      </View>
      {phases ? (
        <Text style={[typography.caption, { color: colors.videoInkMuted }]}>
          {[
            phases.ranges.find((r) => frame >= r.startFrame && frame <= r.endFrame)?.id,
            frame === phases.impactFrame ? 'impact' : undefined,
          ]
            .filter((x, i, arr): x is PhaseId => !!x && arr.indexOf(x) === i)
            .map((id) => (id === 'impact' && frame === phases.impactFrame ? s10.impactLabel : phaseLabel[id]))
            .join('・')}
        </Text>
      ) : null}
    </View>
  );
}

/** 暗い舞台の上のアイコンボタン（44px 以上） */
export function StageButton({
  icon,
  label,
  onPress,
  disabled,
  active,
  big,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
  big?: boolean;
}) {
  const size = big ? touch.playButton : touch.min;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active ? colors.inkInverse : colors.videoControl,
        opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <Icon name={icon} size={big ? 30 : 22} color={active ? colors.videoBg : colors.inkInverse} />
    </Pressable>
  );
}

export type PendingShape = { color: PenColor; strokes: Pt[][] };

/**
 * 書き込みの入力（舞台に重ねる）。手書き・線・矢印・円はドラッグ、角度は3点をタップ。
 * 確定した図形は onAdd で正規化座標の折れ線として返す。
 */
export function DrawPad({
  w,
  h,
  tool,
  color,
  onAdd,
}: {
  w: number;
  h: number;
  tool: DrawTool;
  color: PenColor;
  onAdd: (s: PendingShape) => void;
}) {
  const [pts, setPts] = useState<Pt[]>([]);
  const aspect = h > 0 ? w / h : 1;
  const norm = (e: GestureResponderEvent): Pt => [e.nativeEvent.locationX / w, e.nativeEvent.locationY / h];
  const finish = (all: Pt[]) => {
    const strokes = shapeToStrokes(tool, all, aspect);
    if (strokes.length) onAdd({ color, strokes });
    setPts([]);
  };
  const penHex = coachPens.find((p) => p.id === color)?.color ?? coachPens[0].color;
  const preview = pts.length >= 2 ? shapeToStrokes(tool === 'angle' ? 'free' : tool, pts, aspect) : [];
  return (
    <View
      style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        const p = norm(e);
        if (tool === 'angle') {
          const next = [...pts, p];
          if (next.length >= 3) finish(next);
          else setPts(next);
        } else setPts([p]);
      }}
      onResponderMove={(e) => {
        if (tool === 'angle') return;
        const p = norm(e);
        setPts((cur) => (tool === 'free' ? [...cur, p] : [cur[0] ?? p, p]));
      }}
      onResponderRelease={() => {
        if (tool !== 'angle') finish(pts);
      }}
    >
      <Svg width={w} height={h} pointerEvents="none">
        {preview.map((s, i) => {
          const p = s.map(([x, y]) => `${x * w},${y * h}`).join(' ');
          return (
            <G key={i}>
              <Polyline points={p} fill="none" stroke={coachPenHalo} strokeWidth={coachPenHaloWidth} strokeLinecap="round" />
              <Polyline points={p} fill="none" stroke={penHex} strokeWidth={coachPenWidth} strokeLinecap="round" />
            </G>
          );
        })}
        {tool === 'angle'
          ? pts.map(([x, y], i) => <Rect key={i} x={x * w - 6} y={y * h - 6} width={12} height={12} rx={6} fill={penHex} stroke="#000" strokeWidth={2} />)
          : null}
      </Svg>
    </View>
  );
}

/** 3色のペン（色だけで区別しないよう、番号も添える）。allowed でペンを絞る（ラリー画面はマゼンタとライムだけ：design-system 8.3） */
export function PenPicker({ value, onChange, label, allowed }: { value: PenColor; onChange: (c: PenColor) => void; label: string; allowed?: readonly PenColor[] }) {
  const pens = allowed ? coachPens.filter((p) => allowed.includes(p.id)) : coachPens;
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
      <Text style={[typography.caption, { color: colors.videoInkMuted }]}>{label}</Text>
      {pens.map((p, i) => (
        <Pressable
          key={p.id}
          accessibilityRole="radio"
          accessibilityLabel={`${label} ${i + 1}`}
          accessibilityState={{ selected: value === p.id }}
          onPress={() => onChange(p.id)}
          style={{
            width: touch.min,
            height: touch.min,
            borderRadius: touch.min / 2,
            backgroundColor: p.color,
            borderWidth: value === p.id ? 4 : 2,
            borderColor: value === p.id ? colors.inkInverse : '#000',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontWeight: '800', color: '#000' }}>{i + 1}</Text>
        </Pressable>
      ))}
    </View>
  );
}

