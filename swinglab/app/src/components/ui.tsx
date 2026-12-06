/**
 * 共通の部品（design-system.md）。色・文字はデザイン部の theme.ts だけを使う。
 */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { referenceLabel, verdictLabel } from '@/copy/ja';
import type { DisplayLevel } from '@/lib/present';
import { colors, iconPaths, radius, spacing, touch, typography, verdict, type Verdict } from '@/theme';

export const num = { fontVariant: ['tabular-nums'] as TextStyle['fontVariant'] };

export function Screen({
  children,
  scroll = true,
  style,
  footer,
}: {
  children: ReactNode;
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
  footer?: ReactNode;
}) {
  return (
    <View style={styles.screen}>
      {scroll ? (
        <ScrollView contentContainerStyle={[styles.screenContent, style]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.screenContent, { flex: 1 }, style]}>{children}</View>
      )}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
}

export function Card({
  children,
  style,
  accent,
  dashed,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 左端の太線の色（判定） */
  accent?: string;
  dashed?: boolean;
}) {
  return (
    <View
      style={[
        styles.card,
        accent ? { borderLeftWidth: 6, borderLeftColor: accent } : null,
        dashed ? { borderLeftWidth: 6, borderLeftColor: verdict.unknown.color, borderStyle: 'dashed' } : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function H1({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={[typography.title, { color: colors.ink }]} accessibilityRole="header">
        {children}
      </Text>
      {sub ? <Text style={[typography.meta, { color: colors.inkMuted }]}>{sub}</Text> : null}
    </View>
  );
}

export function H2({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.rowBetween}>
      <Text style={[typography.heading, { color: colors.ink, flexShrink: 1 }]} accessibilityRole="header">
        {children}
      </Text>
      {right}
    </View>
  );
}

export function Body({ children, style, muted }: { children: ReactNode; style?: StyleProp<TextStyle>; muted?: boolean }) {
  return <Text style={[typography.body, { color: muted ? colors.inkMuted : colors.ink }, style]}>{children}</Text>;
}

export function Meta({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[typography.meta, { color: colors.inkMuted }, style]}>{children}</Text>;
}

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  icon,
  busy,
  style,
  accessibilityHint,
}: {
  title: string;
  onPress?: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'link';
  disabled?: boolean;
  icon?: ReactNode;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const primary = kind === 'primary';
  const danger = kind === 'danger';
  if (kind === 'link') {
    return (
      <Pressable
        accessibilityRole="link"
        onPress={onPress}
        disabled={disabled}
        style={({ pressed }) => [{ minHeight: touch.min, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }, style]}
      >
        <Text style={[typography.label, styles.link, disabled && { opacity: 0.4 }]}>{title}</Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!busy }}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        primary && { backgroundColor: pressed ? colors.primaryPressed : colors.primary, borderColor: colors.primary },
        danger && { backgroundColor: verdict.alert.color, borderColor: verdict.alert.color },
        (disabled || busy) && { opacity: 0.45 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={primary || danger ? colors.inkInverse : colors.primary} /> : icon}
      <Text style={[typography.button, { color: primary || danger ? colors.inkInverse : colors.primary }]}>{title}</Text>
    </Pressable>
  );
}

/** 一覧の行（タップで先へ） */
export function NavRow({ title, sub, onPress, right }: { title: string; sub?: string; onPress: () => void; right?: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.navRow, pressed && { backgroundColor: colors.surfaceSunken }]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[typography.subheading, { color: colors.ink }]}>{title}</Text>
        {sub ? <Meta>{sub}</Meta> : null}
      </View>
      {right}
      <Text style={[typography.heading, { color: colors.ink2 }]}>›</Text>
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  style,
  disabled,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}) {
  const content = (
    <Text style={[typography.label, { color: selected ? colors.inkInverse : colors.ink2 }, disabled && { color: colors.inkMuted }]}>
      {label}
    </Text>
  );
  if (!onPress) return <View style={[styles.chip, selected && styles.chipOn, style]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={[styles.chip, selected && styles.chipOn, disabled && { borderStyle: 'dashed', opacity: 0.6 }, style]}
    >
      {content}
    </Pressable>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  dark,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  dark?: boolean;
}) {
  return (
    <View style={[styles.seg, dark && { backgroundColor: colors.videoControl }]} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.segItem, on && { backgroundColor: colors.surface }]}
          >
            <Text
              numberOfLines={1}
              style={[typography.label, { color: on ? colors.ink : dark ? colors.videoInkMuted : colors.ink2 }]}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ToggleRow({
  label,
  note,
  value,
  onChange,
  disabled,
}: {
  label: string;
  note?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.rowBetween, { minHeight: touch.min, gap: spacing.md }]}>
      <View style={{ flex: 1 }}>
        <Text style={[typography.body, { color: colors.ink }]}>{label}</Text>
        {note ? <Meta>{note}</Meta> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.primary, false: colors.border }}
      />
    </View>
  );
}

export function CheckRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={[styles.rowStart, { minHeight: touch.min, gap: spacing.md }]}
    >
      <View style={[styles.checkbox, value && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
        {value ? <Text style={{ color: colors.inkInverse, fontWeight: '800' }}>✓</Text> : null}
      </View>
      <Text style={[typography.body, { color: colors.ink, flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}

/** 情報・注意の帯（診断ではない注意書きなど） */
export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'alert' }) {
  const border = tone === 'alert' ? verdict.alert.color : tone === 'warn' ? verdict.caution.color : colors.border;
  const bg = tone === 'alert' ? verdict.alert.tint : tone === 'warn' ? verdict.caution.tint : colors.surface;
  return (
    <View style={[styles.notice, { borderColor: border, backgroundColor: bg }]} accessibilityRole="summary">
      <Svg width={20} height={20} viewBox="0 0 24 24" style={{ marginTop: 3 }}>
        <Circle cx={12} cy={12} r={10} stroke={colors.primary} strokeWidth={2} fill="none" />
        <Path d="M12 10.5v6 M12 7v1.5" stroke={colors.primary} strokeWidth={2.4} strokeLinecap="round" />
      </Svg>
      <Text style={[typography.bodySmall, { color: tone === 'warn' ? verdict.caution.ink : colors.ink2, flex: 1 }]}>
        {children}
      </Text>
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={{ padding: spacing.xxl, alignItems: 'center', gap: spacing.md }}>
      <ActivityIndicator color={colors.primary} />
      {label ? <Meta>{label}</Meta> : null}
    </View>
  );
}

// ───────── 判定のアイコン・バッジ（色＋形＋ことば） ─────────

export function VerdictIcon({ level, size = 20 }: { level: DisplayLevel; size?: number }) {
  const v: Verdict = level === 'reference' ? 'caution' : level;
  const t = verdict[v];
  const p = iconPaths[t.icon];
  const faded = level === 'reference';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" opacity={faded ? 0.55 : 1}>
      {v === 'unknown' ? (
        <Path d={p.shape} stroke={t.color} strokeWidth={2} strokeDasharray="3.2 2.4" fill="none" />
      ) : (
        <Path d={p.shape} fill={t.color} />
      )}
      <Path
        d={p.glyph}
        stroke={t.glyph}
        strokeWidth={v === 'alert' ? 2.8 : 2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

export function levelLabel(level: DisplayLevel): string {
  return level === 'reference' ? referenceLabel : verdictLabel[level];
}

export function VerdictBadge({ level, count, small }: { level: DisplayLevel; count?: number; small?: boolean }) {
  const v: Verdict = level === 'reference' ? 'caution' : level;
  const t = verdict[v];
  const ref = level === 'reference';
  return (
    <View
      accessibilityLabel={`${levelLabel(level)}${count != null ? ` ${count}` : ''}`}
      style={[
        styles.badge,
        small && { height: 26, paddingHorizontal: spacing.sm },
        {
          backgroundColor: ref ? colors.surface : t.badgeBg,
          borderColor: t.badgeStyle === 'tint' ? t.badgeBg : t.border,
          borderStyle: t.badgeStyle === 'dashed' || ref ? 'dashed' : 'solid',
          borderWidth: t.badgeStyle === 'outline' || t.badgeStyle === 'dashed' || ref ? 2 : 1,
        },
      ]}
    >
      <VerdictIcon level={level} size={small ? 16 : 20} />
      <Text style={[small ? typography.caption : typography.label, { color: ref ? t.ink : t.badgeFg, fontWeight: '700' }]}>
        {levelLabel(level)}
        {count != null ? ` ${count}` : ''}
      </Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  screenContent: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  footer: {
    padding: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    flexDirection: 'row',
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: spacing.lg,
    gap: spacing.sm,
    overflow: 'hidden',
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  rowStart: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: {
    minHeight: touch.primary,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    flexGrow: 1,
  },
  link: { color: colors.primary, textDecorationLine: 'underline' },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  chip: {
    minHeight: touch.min,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  seg: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSunken,
    borderRadius: radius.md,
    padding: spacing.xs,
    gap: spacing.xs,
  },
  segItem: {
    flex: 1,
    minHeight: touch.min,
    borderRadius: radius.md - 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  checkbox: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.ink2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderWidth: 1.5,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
});
