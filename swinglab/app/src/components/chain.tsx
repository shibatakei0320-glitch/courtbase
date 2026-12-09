/**
 * S09 運動連鎖のタイミング図（design-system 4.5）と速さの受け渡しの矢印。
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Text as SvgText } from 'react-native-svg';

import type { ChainSegmentId } from '@/analysis/types';
import { fmt, s09, s10, segmentLabel } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { ratioLabel, SEGMENT_COPY_KEY, type ChainChartModel, type SpeedRow } from '@/lib/chain';
import { chainChart as cc, colors, spacing, typography, verdict } from '@/theme';

import { num, styles as ui, VerdictIcon } from './ui';

const LABEL_W = 84;
const segName = (id: ChainSegmentId) => segmentLabel[SEGMENT_COPY_KEY[id]];

export function ChainChart({ model, onPeak }: { model: ChainChartModel; onPeak: (frame: number) => void }) {
  const [w, setW] = useState(0);
  const lane = cc.laneHeight + 12;
  const H = lane * model.rows.length + 30;
  const plotW = Math.max(10, w - LABEL_W - 10);
  const X = (x: number) => LABEL_W + ((x - model.xMin) / (model.xMax - model.xMin)) * plotW;
  const ticks: number[] = [];
  for (let t = Math.ceil(model.xMin * 10) / 10; t <= model.xMax + 1e-9; t += 0.1) ticks.push(Math.round(t * 10) / 10);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ minHeight: H }}>
      {w > 0 ? (
        <View>
          <Svg width={w} height={H}>
            {model.rows.map((r, i) => {
              const base = lane * (i + 1) - 6;
              const Y = (y: number) => base - (y / model.yMax) * (cc.laneHeight - 8);
              const d = r.points.map((p, k) => `${k ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ');
              const area = r.points.length ? `${d} L${X(r.points[r.points.length - 1].x)} ${base} L${X(r.points[0].x)} ${base} Z` : '';
              return (
                <G key={r.id}>
                  <SvgText x={0} y={base - 6} fontSize={15} fontWeight="700" fill={colors.ink}>
                    {segName(r.id)}
                  </SvgText>
                  <Line x1={LABEL_W} y1={base} x2={w - 4} y2={base} stroke={cc.baseline} strokeWidth={1} />
                  {area ? <Path d={area} fill={cc.area} /> : null}
                  {d ? <Path d={d} stroke={cc.curve} strokeWidth={cc.curveWidth} fill="none" /> : null}
                  {r.peak && r.rank != null ? (
                    <G>
                      <Circle
                        cx={X(r.peak.x)}
                        cy={Y(r.peak.y)}
                        r={cc.peakRadius}
                        fill={r.swapped ? cc.peakOutOfOrder.fill : cc.peakInOrder.fill}
                        stroke={r.swapped ? cc.peakOutOfOrder.stroke : '#FFFFFF'}
                        strokeWidth={2}
                      />
                      <SvgText
                        x={X(r.peak.x)}
                        y={Y(r.peak.y) + 5}
                        fontSize={14}
                        fontWeight="800"
                        textAnchor="middle"
                        fill={r.swapped ? cc.peakOutOfOrder.text : cc.peakInOrder.text}
                      >
                        {String(r.rank)}
                      </SvgText>
                    </G>
                  ) : null}
                </G>
              );
            })}
            <Line x1={X(0)} y1={4} x2={X(0)} y2={H - 26} stroke={cc.impactLine} strokeWidth={1.5} strokeDasharray="5 4" />
            {ticks.map((t) => (
              <SvgText
                key={t}
                x={X(t)}
                y={H - 6}
                fontSize={13}
                fill={t === 0 ? colors.ink : colors.inkMuted}
                fontWeight={t === 0 ? '700' : '400'}
                textAnchor="middle"
              >
                {t === 0 ? s10.impactLabel : fmt(missing.s09.tickSec, { sec: t.toFixed(1) })}
              </SvgText>
            ))}
          </Svg>
          {/* ピークのタップ領域（44以上） */}
          {model.rows.map((r, i) =>
            r.peak ? (
              <Pressable
                key={r.id}
                accessibilityRole="button"
                accessibilityLabel={fmt(missing.s09.peakA11y, { segment: segName(r.id), rank: r.rank })}
                onPress={() => onPeak(r.peak!.frame)}
                style={{
                  position: 'absolute',
                  left: X(r.peak.x) - 22,
                  top: lane * (i + 1) - 6 - (r.peak.y / model.yMax) * (cc.laneHeight - 8) - 22,
                  width: 44,
                  height: 44,
                }}
              />
            ) : null,
          )}
        </View>
      ) : null}
      <View style={[ui.wrap, { marginTop: spacing.sm }]}>
        <Legend fill={cc.peakInOrder.fill} text={missing.s09.inOrder} />
        <Legend fill={cc.peakOutOfOrder.fill} stroke={cc.peakOutOfOrder.stroke} text={missing.s09.outOfOrder} />
        <Text style={[typography.caption, { color: colors.ink2 }]}>- - {missing.s09.impactLine}</Text>
      </View>
    </View>
  );
}

function Legend({ fill, stroke, text }: { fill: string; stroke?: string; text: string }) {
  return (
    <View style={ui.rowStart}>
      <Svg width={18} height={18}>
        <Circle cx={9} cy={9} r={7} fill={fill} stroke={stroke ?? fill} strokeWidth={2} />
      </Svg>
      <Text style={[typography.caption, { color: colors.ink2 }]}>{text}</Text>
    </View>
  );
}

export function SpeedHandoff({ rows }: { rows: SpeedRow[] }) {
  return (
    <View style={{ gap: 0 }}>
      {rows.map((r, i) => {
        const slow = r.ratio != null && r.ratio < 1;
        return (
          <View
            key={r.from}
            style={[st.speedRow, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
            accessibilityLabel={`${segName(r.from)}から${segName(r.to)}：${r.ratio != null ? fmt(s09.speedRatio, { ratio: ratioLabel(r.ratio) }) : '—'}`}
          >
            <View style={[ui.rowStart, { width: 130 }]}>
              {slow ? <VerdictIcon level="caution" size={16} /> : null}
              <Text style={[typography.bodySmall, { color: colors.ink }]}>
                {segName(r.from)} → {segName(r.to)}
              </Text>
            </View>
            <View style={{ flex: 1, height: 24, justifyContent: 'center' }}>
              {r.ratio != null ? (
                <Svg width="100%" height={24} viewBox="0 0 100 24" preserveAspectRatio="none">
                  <Line
                    x1={2}
                    y1={12}
                    x2={86}
                    y2={12}
                    stroke={slow ? verdict.caution.color : colors.primary}
                    strokeWidth={r.width}
                    strokeDasharray={slow ? '4 3' : undefined}
                  />
                  <Polygon points="86,3 99,12 86,21" fill={slow ? verdict.caution.color : colors.primary} />
                </Svg>
              ) : null}
            </View>
            <Text style={[typography.subheading, num, { width: 56, textAlign: 'right', color: slow ? verdict.caution.ink : colors.ink }]}>
              {r.ratio != null ? fmt(s09.speedRatio, { ratio: ratioLabel(r.ratio) }) : '—'}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  speedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
});
