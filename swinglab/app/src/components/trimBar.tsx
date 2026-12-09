/** S04 切り出し範囲のつまみ（開始・終了）。つまみはドラッグ、またはコマ単位のボタンで動かす。 */
import { useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';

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
  // ドラッグ：触れた位置に近い方のつまみを、指の位置へ動かす（子の View は pointerEvents="none" なので locationX は帯の中の位置）
  const dragTo = (x: number, handle: 'start' | 'end') => {
    if (!w || !duration) return;
    const next = moveTrim(trim, handle, (x / w) * duration, duration);
    onChange(next);
    onSeek(handle === 'start' ? next.start : next.end);
  };
  const grant = (e: GestureResponderEvent) => {
    const x = e.nativeEvent.locationX;
    const sx0 = duration ? (trim.start / duration) * w : 0;
    const ex0 = duration ? (trim.end / duration) * w : 0;
    const handle = Math.abs(x - sx0) <= Math.abs(x - ex0) ? 'start' : 'end';
    setActive(handle);
    dragTo(x, handle);
  };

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
      <View style={st.track} onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={grant}
        onResponderMove={(e) => dragTo(e.nativeEvent.locationX, active)}
      >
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
