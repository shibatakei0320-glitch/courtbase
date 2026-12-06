/** S04 切り出し範囲のつまみ（開始・終了）。つまみはドラッグ、またはコマ単位のボタンで動かす。 */
import { useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';

import { fmt, s04 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { formatSec } from '@/lib/format';
import { moveTrim, type Trim } from '@/lib/trim';
import { colors, radius, spacing, typography } from '@/theme';

import { Button, num, Segmented } from './ui';

export function TrimBar({
  duration,
  trim,
  fps,
  onChange,
  onSeek,
}: {
  duration: number;
  trim: Trim;
  fps: number;
  onChange: (t: Trim) => void;
  /** 動かした側の時刻をプレビューに出す */
  onSeek: (sec: number) => void;
}) {
  const [w, setW] = useState(0);
  const [active, setActive] = useState<'start' | 'end'>('start');
  const state = useRef({ trim, w, duration, onChange, onSeek, handle: 'start' as 'start' | 'end', x0: 0 });
  state.current = { ...state.current, trim, w, duration, onChange, onSeek };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        const s = state.current;
        const x = e.nativeEvent.locationX;
        const sx = (s.trim.start / s.duration) * s.w;
        const ex = (s.trim.end / s.duration) * s.w;
        s.handle = Math.abs(x - sx) <= Math.abs(x - ex) ? 'start' : 'end';
        s.x0 = s.handle === 'start' ? sx : ex;
        setActive(s.handle);
      },
      onPanResponderMove: (_e, g) => {
        const s = state.current;
        if (!s.w) return;
        const t = ((s.x0 + g.dx) / s.w) * s.duration;
        const next = moveTrim(s.trim, s.handle, t, s.duration);
        s.onChange(next);
        s.onSeek(s.handle === 'start' ? next.start : next.end);
      },
    }),
  ).current;

  const step = (dir: 1 | -1) => {
    const cur = active === 'start' ? trim.start : trim.end;
    const next = moveTrim(trim, active, cur + dir / fps, duration);
    onChange(next);
    onSeek(active === 'start' ? next.start : next.end);
  };

  const sx = duration ? (trim.start / duration) * w : 0;
  const ex = duration ? (trim.end / duration) * w : 0;
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={st.track} onLayout={(e) => setW(e.nativeEvent.layout.width)} {...pan.panHandlers}>
        <View style={[st.range, { left: sx, width: Math.max(2, ex - sx) }]} pointerEvents="none" />
        <View style={[st.handle, { left: sx - 14 }, active === 'start' && st.handleOn]} pointerEvents="none" />
        <View style={[st.handle, { left: ex - 14 }, active === 'end' && st.handleOn]} pointerEvents="none" />
      </View>
      <Text style={[typography.subheading, num, { color: colors.ink }]}>
        {fmt(missing.s04.range, { start: formatSec(trim.start), end: formatSec(trim.end) })}　{fmt(s04.length, { sec: formatSec(trim.end - trim.start, 1) })}
      </Text>
      <Segmented
        value={active}
        onChange={setActive}
        options={[
          { value: 'start', label: missing.s04.start },
          { value: 'end', label: missing.s04.end },
        ]}
      />
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button kind="secondary" title={s04.frameBack} onPress={() => step(-1)} />
        <Button kind="secondary" title={s04.frameStep} onPress={() => step(1)} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  track: {
    height: 56,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSunken,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  range: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    backgroundColor: colors.primaryTint,
    borderColor: colors.primary,
    borderWidth: 2,
    borderRadius: radius.sm,
  },
  handle: {
    position: 'absolute',
    top: 2,
    width: 28,
    height: 50,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 3,
    borderColor: colors.ink2,
  },
  handleOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
});
