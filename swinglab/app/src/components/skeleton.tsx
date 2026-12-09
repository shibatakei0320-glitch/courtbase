/**
 * 骨格の重ね描き（design-system 4.8）：すべての線を「黒の縁取り（halo）→ 本体」の2回描き。利き腕は黄色。
 * 推定できていない関節（可視度が低い）は点線・薄く。コーチの書き込み（3色）も同じ考え方で縁取りする。
 */
import { Fragment } from 'react';
import Svg, { Circle, G, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import type { Hand, PoseFrame } from '@/analysis/types';
import type { Drawing } from '@/api/types';
import { angleDeg, isAngleStroke, type Pt } from '@/lib/drawing';
import { LOW_VISIBILITY, skeletonEdges, SKELETON_JOINTS } from '@/lib/track';
import { coachPenHalo, coachPenHaloWidth, coachPens, coachPenWidth, skeleton as sk } from '@/theme';

export type OverlayTag = { x: number; y: number; text: string; color: string };

export function SkeletonLayer({
  frame,
  hand,
  width,
  height,
  tags = [],
}: {
  frame: PoseFrame | undefined;
  hand: Hand;
  width: number;
  height: number;
  tags?: OverlayTag[];
}) {
  const lm = frame?.landmarks ?? [];
  if (!lm.length) return null;
  const { body, leadArm } = skeletonEdges(hand);
  const P = (i: number) => ({ x: lm[i].x * width, y: lm[i].y * height, low: lm[i].visibility < LOW_VISIBILITY });
  const seg = (a: number, b: number, color: string, w: number, key: string) => {
    const p = P(a);
    const q = P(b);
    const low = p.low || q.low;
    const dash = low ? sk.lowConfidenceDash.join(' ') : undefined;
    const op = low ? sk.lowConfidenceOpacity : 1;
    return (
      <G key={key} opacity={op}>
        <Line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={sk.halo} strokeWidth={sk.haloWidth} strokeLinecap="round" />
        <Line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={color} strokeWidth={w} strokeLinecap="round" strokeDasharray={dash} />
      </G>
    );
  };
  const nose = P(0);
  const headR = Math.max(6, Math.hypot(P(11).x - P(12).x, P(11).y - P(12).y) * 0.28);
  return (
    <G>
      <G opacity={nose.low ? sk.lowConfidenceOpacity : 1}>
        <Circle cx={nose.x} cy={nose.y} r={headR} fill="none" stroke={sk.halo} strokeWidth={sk.haloWidth} />
        <Circle cx={nose.x} cy={nose.y} r={headR} fill="none" stroke={sk.line} strokeWidth={sk.lineWidth} />
      </G>
      {body.map(([a, b]) => seg(a, b, sk.line, sk.lineWidth, `b${a}-${b}`))}
      {leadArm.map(([a, b]) => seg(a, b, sk.leadArm, sk.leadArmWidth, `l${a}-${b}`))}
      {SKELETON_JOINTS.map((i) => {
        const p = P(i);
        return (
          <Circle
            key={`j${i}`}
            cx={p.x}
            cy={p.y}
            r={sk.jointRadius}
            fill={sk.joint}
            stroke="#000"
            strokeWidth={1.5}
            opacity={p.low ? sk.lowConfidenceOpacity : 1}
          />
        );
      })}
      {tags.map((t, i) => (
        <G key={`t${i}`}>
          <Rect x={t.x - 4} y={t.y - 16} width={t.text.length * 14 + 16} height={28} rx={14} fill={t.color} stroke="#FFFFFF" strokeWidth={2} />
          <SvgText x={t.x + 4} y={t.y + 4} fontSize={14} fontWeight="800" fill="#FFFFFF">
            {t.text}
          </SvgText>
        </G>
      ))}
    </G>
  );
}

const penColor = (id: string) => coachPens.find((p) => p.id === id)?.color ?? coachPens[0].color;

/** 書き込み（正規化座標の折れ線）を描く。3点の折れ線には角度を添える */
export function DrawingLayer({ drawings, width, height }: { drawings: Drawing[]; width: number; height: number }) {
  const aspect = height > 0 ? width / height : 1;
  return (
    <G>
      {drawings.map((d, di) =>
        d.strokes.map((st, si) => {
          const pts = st.map(([x, y]) => `${x * width},${y * height}`).join(' ');
          const color = penColor(d.color);
          return (
            <Fragment key={`${di}-${si}`}>
              <Polyline points={pts} fill="none" stroke={coachPenHalo} strokeWidth={coachPenHaloWidth} strokeLinecap="round" strokeLinejoin="round" />
              <Polyline points={pts} fill="none" stroke={color} strokeWidth={coachPenWidth} strokeLinecap="round" strokeLinejoin="round" />
              {isAngleStroke(st as Pt[]) ? (
                <SvgText
                  x={st[1][0] * width + 10}
                  y={st[1][1] * height - 10}
                  fontSize={16}
                  fontWeight="800"
                  fill={color}
                  stroke="#000"
                  strokeWidth={0.6}
                >
                  {`${Math.round(angleDeg(st[0] as Pt, st[1] as Pt, st[2] as Pt, aspect))}°`}
                </SvgText>
              ) : null}
            </Fragment>
          );
        }),
      )}
    </G>
  );
}

/** 小さな骨格サムネイル（一覧・比較） */
export function SkeletonThumb({
  frame,
  hand,
  width,
  height,
  aspect,
}: {
  frame: PoseFrame | undefined;
  hand: Hand;
  width: number;
  height: number;
  /** 元動画の幅/高さ */
  aspect: number;
}) {
  // 元の縦横比を保って中央に置く
  let w = width;
  let h = width / aspect;
  if (h > height) {
    h = height;
    w = height * aspect;
  }
  return (
    <Svg width={width} height={height} style={{ backgroundColor: '#2E5A6B', borderRadius: 10 }}>
      <G x={(width - w) / 2} y={(height - h) / 2}>
        <SkeletonLayer frame={frame} hand={hand} width={w} height={h} />
      </G>
    </Svg>
  );
}
