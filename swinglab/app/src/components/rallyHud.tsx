/**
 * S24 の HUD（design-system §8・theme.rallyHud）：上の帯（何球目・推定球速・ショット・コース）、
 * 動画の上（軌跡・今の球の輪・ラベル・相手の札・球速が出ない札）、下の帯（深い球・直近5球・着地点）。
 * 判定の色（赤・黄土・緑）は使わない。「—」（測れない）と「まだ打っていない球」は見た目を分ける（8.7）。
 */
import { Pressable, Text, View, type TextStyle } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Polyline } from 'react-native-svg';

import { notify } from '@/components/confirm';
import { rally as copy, fmt } from '@/copy/ja';
import { courseText, deepTicks, MISSING_REASON_SHORT, percent, reasonFor, shotTypeText, type HudModel, type Overlay, type RecentSlot } from '@/lib/rallyView';
import { rallyHud as H } from '@/theme';

import { CourtMap } from './courtMap';

const tab: TextStyle = { fontVariant: ['tabular-nums'] };
const pad2 = (n: number) => String(n).padStart(2, '0');

function Label({ children, style }: { children: string; style?: TextStyle }) {
  return <Text style={[H.type.label, { color: H.inkMuted }, style]}>{children}</Text>;
}

/** 約 65 km/h（測れないときは「—」） */
function Speed({ kmh, big = true }: { kmh: number | null | undefined; big?: boolean }) {
  if (kmh == null) return <Text style={[big ? H.type.bigNumber : H.type.barValue, { color: H.inkMuted, fontStyle: 'normal' }]}>{H.noValue}</Text>;
  return (
    <Text accessibilityLabel={fmt(copy.speed.a11y, { kmh })} style={{ color: H.ink }}>
      <Text style={{ fontSize: 14, fontWeight: '800' }}>約</Text>
      <Text style={[big ? H.type.bigNumber : H.type.barValue, tab, { color: H.ink }]}>{` ${kmh}`}</Text>
      <Text style={[H.type.unit, { color: H.accent }]}> km/h</Text>
    </Text>
  );
}

function Word({ text }: { text: string | null }) {
  if (!text) return <Text style={[H.type.word, { color: H.inkMuted }]}>{H.noValue}</Text>;
  return (
    <Text numberOfLines={1} adjustsFontSizeToFit style={[text.length >= 5 ? H.type.wordLong : H.type.word, { color: H.ink }]}>
      {text}
    </Text>
  );
}

export function HudTop({ model, overlay, landscape }: { model: HudModel; overlay?: boolean; landscape?: boolean }) {
  const s = model.current;
  const height = landscape ? H.layout.landscape.topBand : H.layout.portrait.topBand;
  const cell = { paddingHorizontal: 8, justifyContent: 'center' as const, borderRightWidth: 1, borderRightColor: H.divider };
  return (
    <View
      accessibilityLabel={model.a11y}
      style={{ height, flexDirection: 'row', backgroundColor: H.band, opacity: overlay ? H.bandOverlayOpacity : 1, borderLeftWidth: 4, borderLeftColor: H.accent }}
    >
      {landscape ? (
        <View style={[cell, { width: 120 }]}>
          <Text style={[H.type.label, { color: H.ink }]}>{copy.name}</Text>
          <Text style={[H.type.label, { color: H.inkMuted }]}>SwingLab</Text>
        </View>
      ) : null}
      <View style={[cell, { width: H.layout.columnsTop[0] }]}>
        <Label>{copy.s25.columns.shotNo}</Label>
        <Text style={[H.type.bigNumber, tab, { color: s && !model.lowQuality ? H.accent : H.inkMuted }]}>{s?.playerShotNo != null && !model.lowQuality ? pad2(s.playerShotNo) : H.noValue}</Text>
      </View>
      {model.lowQuality ? (
        // 打った球をうまく見分けられなかったラリー：球速・ショット・コースの欄の代わりに「参考：着地点のみ」
        <View style={[cell, { flex: 1, borderRightWidth: 0, gap: 2 }]}>
          <Label style={{ color: H.ink }}>{copy.quality.hudShort}</Label>
          <Text style={[H.type.label, { color: H.inkMuted, fontWeight: '400' }]} numberOfLines={2}>
            {copy.quality.allLow.title}
          </Text>
        </View>
      ) : (
        <>
          <View style={[cell, { width: H.layout.columnsTop[1] }]}>
            {/* 1球の値なので「推定球速」（まとめの平均「推定の平均球速」と呼び分ける。品質チェック RA-6） */}
            <Label>{copy.speed.label}</Label>
            {s ? <Speed kmh={s.speedKmh} /> : <Text style={[H.type.bigNumber, { color: H.inkMuted, fontStyle: 'normal' }]}>{H.noValue}</Text>}
          </View>
          <View style={[cell, { flex: 1 }]}>
            <Label>{copy.s24.typeLabel}</Label>
            <Word text={s ? shotTypeText(s) : null} />
          </View>
          <View style={[cell, { flex: 1, borderRightWidth: 0 }]}>
            <Label>{copy.s24.courseLabel}</Label>
            <Word text={s ? courseText(s) : null} />
          </View>
        </>
      )}
    </View>
  );
}

function Bars({ slots, barH = 52 }: { slots: RecentSlot[]; barH?: number }) {
  const max = Math.max(100, ...slots.map((s) => (s.kind === 'shot' && s.speedKmh != null ? s.speedKmh : 0)));
  const BAR_H = barH;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, flex: 1 }}>
      {slots.map((s, i) => {
        if (s.kind === 'empty') return <View key={i} style={{ flex: 1 }} />;
        const no = pad2(s.playerShotNo);
        const numberStyle: TextStyle = { fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'center', color: H.inkMuted, letterSpacing: -0.5, ...tab };
        if (s.kind === 'future') {
          // まだ打っていない球：細い実線の基線と番号だけ（「—」は出さない）
          return (
            <View key={i} style={{ flex: 1, alignItems: 'stretch' }}>
              <View style={{ height: 2, backgroundColor: H.bar, opacity: 0.6, marginBottom: 2 }} />
              <Text numberOfLines={1} style={numberStyle}>{no}</Text>
            </View>
          );
        }
        const cur = s.current;
        if (s.speedKmh == null) {
          // 測れなかった球：点線の基線と「—」（今の球なら基線を水色に）
          return (
            <View key={i} style={{ flex: 1, alignItems: 'stretch' }}>
              <Text style={[H.type.barValue, { color: H.inkMuted, textAlign: 'center', fontStyle: 'normal' }]}>{H.noValue}</Text>
              <View style={{ height: 0, borderTopWidth: 2, borderStyle: 'dashed', borderColor: cur ? H.accent : H.inkMuted, marginBottom: 2 }} />
              <Text numberOfLines={1} style={[numberStyle, cur && { backgroundColor: H.accent, color: H.band, borderRadius: 3 }]}>{no}</Text>
            </View>
          );
        }
        const h = Math.max(6, Math.round((s.speedKmh / max) * BAR_H));
        return (
          <View key={i} style={{ flex: 1, alignItems: 'stretch' }}>
            <Text numberOfLines={1} style={[H.type.barValue, tab, { color: H.ink, textAlign: 'center', letterSpacing: -0.5 }, s.speedKmh >= 100 && { fontSize: 13 }]}>
              {s.speedKmh}
            </Text>
            <View
              style={{
                height: h,
                backgroundColor: cur ? H.accent : H.bar,
                borderWidth: cur ? 2 : 0,
                borderColor: H.ink,
                borderRadius: 3,
                marginBottom: 2,
              }}
            />
            <Text numberOfLines={1} style={[numberStyle, cur && { backgroundColor: H.accent, color: H.band, borderRadius: 3 }]}>{no}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function HudBottom({ model, overlay, landscape, onPressLanding }: { model: HudModel; overlay?: boolean; landscape?: boolean; onPressLanding?: (seq: number) => void }) {
  const height = landscape ? H.layout.landscape.bottomBand : H.layout.portrait.bottomBand;
  const pct = percent(model.deep.count, model.deep.of);
  const ticks = deepTicks(model.deep.count, model.deep.of);
  const mapH = height - 30;
  const mapW = Math.round(mapH * 0.46);
  return (
    <View style={{ height, flexDirection: 'row', backgroundColor: H.band, opacity: overlay ? H.bandOverlayOpacity : 1, paddingVertical: 8 }}>
      <View style={{ width: H.layout.columnsBottom[0], paddingHorizontal: 8, borderRightWidth: 1, borderRightColor: H.divider, gap: 2 }}>
        <Text style={[H.type.label, { color: H.ink }]}>{copy.s24.deepLabel}</Text>
        <Text style={{ color: pct == null ? H.inkMuted : H.accent }}>
          <Text style={[H.type.bigNumber, tab, pct == null && { fontStyle: 'normal' }]}>{pct == null ? H.noValue : pct}</Text>
          {pct != null ? <Text style={H.type.unit}>%</Text> : null}
        </Text>
        <View style={{ flexDirection: 'row', gap: 1.5 }}>
          {Array.from({ length: 10 }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 8, borderWidth: 1, borderColor: H.accent, backgroundColor: i < ticks ? H.accent : 'transparent' }} />
          ))}
        </View>
        {!landscape ? <Text style={[H.type.label, { color: H.inkMuted, fontWeight: '400' }]} numberOfLines={2}>{copy.deep.zone}</Text> : null}
        <Text style={[H.type.label, tab, { color: H.ink }]}>{fmt(copy.deep.value, { count: model.deep.count, of: model.deep.of })}</Text>
      </View>
      <View style={{ flex: 1, paddingHorizontal: 6, borderRightWidth: 1, borderRightColor: H.divider, overflow: 'hidden' }}>
        <Text style={[H.type.label, { color: H.ink }]} numberOfLines={1}>
          {copy.s24.recentLabel}
        </Text>
        {/* 横向きは帯が低いので棒を短くし、数字がラベルに重ならないようにする */}
        <Bars slots={model.recent} barH={landscape ? 24 : 52} />
      </View>
      <View style={{ width: H.layout.columnsBottom[2], paddingHorizontal: 6, flexDirection: 'row', gap: 4 }}>
        <View>
          <Text style={[H.type.label, { color: H.ink }]}>{copy.s24.landingLabel}</Text>
          <CourtMap width={mapW} height={mapH} landings={model.landings} onPressLanding={onPressLanding} />
        </View>
        <View style={{ justifyContent: 'center', gap: 4, flex: 1 }}>
          <Legend kind="ring" text={copy.s24.landingLegend.current} />
          <Legend kind="dot" text={copy.s24.landingLegend.previous} />
          {model.landings.some((l) => l.reference) ? <Legend kind="reference" text={copy.quality.tag} /> : null}
          {/* 狭いので「アプリの定義」はタップで説明を開く（品質チェック RA-軽微2） */}
          <Pressable accessibilityRole="button" accessibilityHint={copy.deep.help.title} onPress={() => notify([copy.deep.help.title, ...copy.deep.help.body].join('\n\n'))} hitSlop={6}>
            <Legend kind="hatch" text={copy.s24.deepLabel} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function Legend({ kind, text }: { kind: 'ring' | 'dot' | 'hatch' | 'reference'; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Svg width={12} height={12}>
        {kind === 'ring' ? <Circle cx={6} cy={6} r={4.5} fill="none" stroke={H.ballCurrent} strokeWidth={2} /> : null}
        {kind === 'dot' ? <Circle cx={6} cy={6} r={2.5} fill={H.ballPrevious} /> : null}
        {kind === 'reference' ? <Circle cx={6} cy={6} r={3.5} fill="none" stroke={H.ballPrevious} strokeWidth={1.4} strokeDasharray={[2, 1.5]} /> : null}
        {kind === 'hatch' ? (
          <G>
            <Polyline points="1,1 11,1 11,11 1,11 1,1" fill={H.deepZoneFill} stroke={H.deepZoneHatch} strokeWidth={1} />
            <Line x1={1} y1={11} x2={11} y2={1} stroke={H.deepZoneHatch} strokeWidth={1} />
          </G>
        ) : null}
      </Svg>
      <Text style={[H.type.label, { color: H.inkMuted, fontSize: 12, lineHeight: 14, flexShrink: 1 }]} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

/**
 * 動画の上に重ねる：軌跡（黒の縁取り→水色、見失った区間は灰色の点線）、今の球の黄色い輪、最初のバウンドの輪、
 * 引き出し線つきのラベル、相手の打球の札、球速が出ない札。w・h は動画の表示の大きさ（px）。
 * 位置は overlay（lib/rallyView の overlayAt：再生時刻のカメラで写した正規化座標）。
 */
export function HudVideoLayer({
  w,
  h,
  model,
  overlay,
  top = 0,
  bottom = 0,
}: {
  w: number;
  h: number;
  model: HudModel;
  overlay: Overlay;
  /** 上に帯が重なるとき、札をその下に置く */
  top?: number;
  /** 下に帯が重なるとき、「推定球速 —」の札をその上に置く */
  bottom?: number;
}) {
  const latest = model.latest;
  const segs = overlay.trail;
  const ball = overlay.ball;
  const toPx = ([x, y]: [number, number]) => `${(x * w).toFixed(1)},${(y * h).toFixed(1)}`;
  const s = model.current && model.current === latest ? model.current : null;
  const label = s && (segs.length || overlay.bounce) ? [shotTypeText(s), courseText(s)].filter(Boolean).join(' · ') : '';
  const anchor = ball ?? (segs.length ? segs[segs.length - 1].pts[segs[segs.length - 1].pts.length - 1] : null);
  const noSpeed = s && s.speedKmh == null ? reasonFor(s, 'speedKmh') : null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}>
      <Svg width={w} height={h}>
        {segs.map((sg, i) =>
          sg.solid ? (
            <G key={i}>
              <Polyline points={sg.pts.map(toPx).join(' ')} fill="none" stroke={H.trajectory.halo} strokeWidth={H.trajectory.haloWidth} strokeLinecap="round" strokeLinejoin="round" />
              <Polyline points={sg.pts.map(toPx).join(' ')} fill="none" stroke={H.trajectory.color} strokeWidth={H.trajectory.width} strokeLinecap="round" strokeLinejoin="round" />
            </G>
          ) : (
            <Polyline key={i} points={sg.pts.map(toPx).join(' ')} fill="none" stroke={H.trajectory.lostColor} strokeWidth={2} strokeDasharray={[...H.trajectory.lostDash]} />
          ),
        )}
        {overlay.bounce ? (
          <Polygon points={overlay.bounce.ring.map(toPx).join(' ')} fill="none" stroke={H.accent} strokeWidth={2.5} strokeLinejoin="round" />
        ) : null}
        {ball ? <Circle cx={ball[0] * w} cy={ball[1] * h} r={9} fill="none" stroke={H.ballCurrent} strokeWidth={3} /> : null}
      </Svg>
      {anchor && label ? (
        <View style={{ position: 'absolute', left: Math.max(6, Math.min(w - 170, anchor[0] * w - 180)), top: Math.max(top + 6, anchor[1] * h - 34), flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ backgroundColor: H.tagOnVideo.bg, borderLeftWidth: H.tagOnVideo.ruleWidth, borderLeftColor: H.tagOnVideo.rule, paddingHorizontal: 8, height: H.tagOnVideo.height + 6, justifyContent: 'center' }}>
            <Text style={{ color: H.ink, fontSize: H.tagOnVideo.fontSize, fontWeight: '700' }}>{label}</Text>
          </View>
          <View style={{ width: 18, height: 2, backgroundColor: H.accent }} />
        </View>
      ) : null}
      {model.opponent ? (
        <View
          style={{
            position: 'absolute',
            right: 8,
            top: top + 8,
            maxWidth: Math.min(200, w * 0.5),
            backgroundColor: H.tagOnVideo.bg,
            borderWidth: 1.5,
            borderColor: H.tagOnVideo.rule,
            borderRadius: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          <Text style={[H.type.label, { color: H.inkMuted }]}>{`${model.opponent.label} ${copy.speed.badge}`}</Text>
          <Text style={[H.type.barValue, tab, { color: model.opponent.shot.speedKmh == null ? H.inkMuted : H.ballCurrent }]}>{model.opponent.speed}</Text>
          {model.opponent.flight ? <Text style={[H.type.label, { color: H.inkMuted, fontWeight: '400' }]}>{model.opponent.flight}</Text> : null}
        </View>
      ) : null}
      {noSpeed ? (
        <View
          style={{
            position: 'absolute',
            right: 8,
            bottom: bottom + 8,
            maxWidth: Math.min(220, w * 0.55),
            backgroundColor: H.tagOnVideo.bg,
            borderWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: H.inkMuted,
            borderRadius: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          <Text style={[H.type.label, { color: H.ink }]}>{`${copy.speed.label}：${H.noValue}`}</Text>
          <Text style={[H.type.label, { color: H.inkMuted, fontWeight: '400' }]} numberOfLines={1}>
            {MISSING_REASON_SHORT[noSpeed]}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** コートの線（動画が無いとき・静止画の下書き用）。再生時刻のコマの位置で描く */
export function CourtLinesLayer({ overlay, w, h, color = 'rgba(255,255,255,0.55)' }: { overlay: Overlay; w: number; h: number; color?: string }) {
  if (!overlay.lines.length) return null;
  return (
    <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      {overlay.lines.map((ln, i) => (
        <Polyline key={i} points={ln.map(([x, y]) => `${(x * w).toFixed(1)},${(y * h).toFixed(1)}`).join(' ')} fill="none" stroke={color} strokeWidth={1.5} />
      ))}
    </Svg>
  );
}
