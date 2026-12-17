/**
 * コートの縮図（上＝奥のベースライン）。着地点（今の球＝黄色の輪、前の球＝白い点、コートの外＝灰色の点、
 * 打った球を見分けられなかったラリーの球＝白抜きの点線の輪「参考」）と、
 * 深い球のゾーン（ベースラインから4m・水色＋45°の斜線、design-system 8.3）。
 * mini：HUD の下の帯（相手コート側だけ強調）。large：まとめ・受け取った側の着地点の図（点をタップでその球へ）。
 */
import { Pressable, View } from 'react-native';
import Svg, { Circle, G, Line, Rect } from 'react-native-svg';

import { COURT } from '@/rally';
import type { Landing } from '@/lib/rallyView';
import { rallyHud } from '@/theme';

const DEEP_M = 4;
const PAD = 4;

/** コート座標（m）→ 図の座標（px）。上が相手側（y が大きい方） */
export function courtToMap(x: number, y: number, w: number, h: number): { px: number; py: number } {
  const iw = w - PAD * 2;
  const ih = h - PAD * 2;
  return {
    px: PAD + ((x + COURT.doublesHalfWidth) / COURT.doublesWidth) * iw,
    py: PAD + ((COURT.halfLength - y) / COURT.length) * ih,
  };
}

/** 斜線（45°）を矩形の中に切り取った線分 */
function hatchLines(x0: number, y0: number, x1: number, y1: number, step: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const w = x1 - x0;
  const h = y1 - y0;
  for (let k = step; k < w + h; k += step) {
    // 線 x + y = k（矩形の左上を原点）
    const ax = Math.min(k, w);
    const ay = k - ax;
    const by = Math.min(k, h);
    const bx = k - by;
    if (ay > h || bx > w) continue;
    out.push([x0 + ax, y0 + ay, x0 + bx, y0 + by]);
  }
  return out;
}

export function CourtMap({
  width,
  height,
  landings,
  onPressLanding,
  dark = true,
  showNearHalf = true,
}: {
  width: number;
  height: number;
  landings: Landing[];
  onPressLanding?: (seq: number) => void;
  dark?: boolean;
  showNearHalf?: boolean;
}) {
  const line = dark ? 'rgba(255,255,255,0.85)' : '#FFFFFF';
  const bg = dark ? 'transparent' : '#16324F';
  const m = (x: number, y: number) => courtToMap(x, y, width, height);
  const S = COURT.singlesHalfWidth;
  const D = COURT.doublesHalfWidth;
  const L = COURT.halfLength;
  const sv = COURT.serviceLineFromNet;
  const tl = m(-D, L);
  const br = m(D, -L);
  const sTl = m(-S, L);
  const sBr = m(S, -L);
  const dz0 = m(-S, L);
  const dz1 = m(S, L - DEEP_M);
  const net = m(0, 0);
  const svFar = m(0, sv);
  const svNear = m(0, -sv);
  const hatch = hatchLines(dz0.px, dz0.py, dz1.px, dz1.py, Math.max(4, width / 14));
  const lw = width > 120 ? 1.6 : 1.1;
  const ringR = width > 120 ? 7 : 4.5;
  const dotR = width > 120 ? 4 : 2.4;

  return (
    <View style={{ width, height }}>
      <Svg width={width} height={height}>
        <Rect x={tl.px} y={tl.py} width={br.px - tl.px} height={br.py - tl.py} fill={bg} />
        {/* 深い球のゾーン */}
        <Rect x={dz0.px} y={dz0.py} width={dz1.px - dz0.px} height={dz1.py - dz0.py} fill={rallyHud.deepZoneFill} />
        {hatch.map(([a, b, c, d], i) => (
          <Line key={i} x1={a} y1={b} x2={c} y2={d} stroke={rallyHud.deepZoneHatch} strokeWidth={1} opacity={0.75} />
        ))}
        {/* 線：ダブルスの外枠・シングルスのサイドライン・サービスライン・センター・ネット */}
        <Rect x={tl.px} y={tl.py} width={br.px - tl.px} height={(showNearHalf ? br.py : net.py) - tl.py} fill="none" stroke={line} strokeWidth={lw} />
        <Line x1={sTl.px} y1={sTl.py} x2={sTl.px} y2={showNearHalf ? sBr.py : net.py} stroke={line} strokeWidth={lw} />
        <Line x1={sBr.px} y1={sTl.py} x2={sBr.px} y2={showNearHalf ? sBr.py : net.py} stroke={line} strokeWidth={lw} />
        <Line x1={sTl.px} y1={svFar.py} x2={sBr.px} y2={svFar.py} stroke={line} strokeWidth={lw} />
        <Line x1={svFar.px} y1={svFar.py} x2={svFar.px} y2={showNearHalf ? svNear.py : net.py} stroke={line} strokeWidth={lw} />
        {showNearHalf ? <Line x1={sTl.px} y1={svNear.py} x2={sBr.px} y2={svNear.py} stroke={line} strokeWidth={lw} /> : null}
        <Line x1={tl.px - 2} y1={net.py} x2={br.px + 2} y2={net.py} stroke={line} strokeWidth={lw * 1.8} />
        {/* 着地点：前の球（点）→ 今の球（輪）の順に描く */}
        <G>
          {landings
            .filter((l) => !l.current)
            .map((l) => {
              const p = m(l.x, l.y);
              // 見分けられなかったラリーの球（参考）：白抜きの点線の輪
              if (l.reference) return <Circle key={l.seq} cx={p.px} cy={p.py} r={dotR + 0.6} fill="none" stroke={rallyHud.ballPrevious} strokeWidth={1.2} strokeDasharray={[2, 1.5]} />;
              return <Circle key={l.seq} cx={p.px} cy={p.py} r={dotR} fill={l.inCourt === 'out' ? '#8A96A3' : rallyHud.ballPrevious} stroke="#0E1B2A" strokeWidth={0.8} />;
            })}
          {landings
            .filter((l) => l.current)
            .map((l) => {
              const p = m(l.x, l.y);
              return <Circle key={l.seq} cx={p.px} cy={p.py} r={ringR} fill="none" stroke={rallyHud.ballCurrent} strokeWidth={2.4} />;
            })}
        </G>
      </Svg>
      {onPressLanding
        ? landings.map((l) => {
            const p = m(l.x, l.y);
            return (
              <Pressable
                key={`p${l.seq}`}
                accessibilityRole="button"
                accessibilityLabel={l.playerShotNo != null ? `${l.playerShotNo}` : undefined}
                onPress={() => onPressLanding(l.seq)}
                hitSlop={8}
                style={{ position: 'absolute', left: p.px - 12, top: p.py - 12, width: 24, height: 24 }}
              />
            );
          })
        : null}
    </View>
  );
}
