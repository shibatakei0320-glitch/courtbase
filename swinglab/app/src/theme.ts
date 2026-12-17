/**
 * SwingLab design tokens (デザイン部).
 * Source of truth: swinglab/docs/design-system.md. Mocks: swinglab/docs/mockups/.
 * Pure TypeScript, no dependencies. Keep values in sync with docs/mockups/assets/swinglab.css.
 */

export type Verdict = 'ok' | 'caution' | 'alert' | 'unknown';

/** Base palette. Text colors meet WCAG AA (>= 4.5:1) on `bg` and `surface`; most exceed 7:1 for outdoor use. */
export const colors = {
  // surfaces
  bg: '#F4F6F5',
  surface: '#FFFFFF',
  surfaceSunken: '#EBEEED',
  border: '#C9CFD4',
  divider: '#E1E5E8',
  // text
  ink: '#111827', // 17.7:1 on white
  ink2: '#374151', // 10.3:1
  inkMuted: '#4B5563', // 7.6:1 — lightest gray allowed for text
  inkInverse: '#FFFFFF',
  // brand / actions
  primary: '#163A5F', // 11.6:1 with white text
  primaryPressed: '#0E2740',
  primaryTint: '#E4ECF5',
  focus: '#2563EB',
  // literature vs app-guide source tags (論文 / アプリの目安値 を必ず分ける)
  literatureTint: '#E9E5F6',
  literatureInk: '#3B2C7A',
  literatureBox: '#F6F4FC',
  appGuideTint: '#FFFFFF',
  appGuideInk: '#374151',
  // conversation
  coach: '#8E1B8E',
  coachTint: '#F7E8F7',
  member: '#163A5F',
  memberTint: '#E4ECF5',
  memberBorder: '#9DB3CC',
  // video / viewer (dark stage)
  videoBg: '#1A1F26',
  videoControl: '#323B46',
  videoToolbar: '#232A33',
  videoInkMuted: '#C9D1DA',
  scrubTrack: '#4A5563',
  scrubDone: '#9DB8D6',
} as const;

/**
 * Verdict tokens. Never use color alone: always render `icon` + `label` (and shape/fill differ per verdict).
 * Palette ok/caution/alert validated for CVD (protan/deutan/tritan ΔE >= 8) and normal vision (ΔE >= 15).
 */
export const verdict: Record<
  Verdict,
  {
    label: string; // 仮置き。正式文言はライティング部 copy/ja.ts
    /** main mark color (icons, meters, card left rule) */
    color: string;
    /** text color when placed on `tint` */
    ink: string;
    /** badge background */
    tint: string;
    /** badge border */
    border: string;
    /** badge fill style: alert is solid (strongest), others tinted */
    badgeStyle: 'tint' | 'outline' | 'solid' | 'dashed';
    badgeBg: string;
    badgeFg: string;
    /** glyph color inside the icon shape */
    glyph: string;
    /** brighter variant for the dark video stage (markers, angle arcs) */
    onVideo: string;
    /** icon shape name in our SVG set (see iconPaths) */
    icon: 'verdict-ok' | 'verdict-caution' | 'verdict-alert' | 'verdict-unknown';
    /** fallback name for @expo/vector-icons MaterialCommunityIcons */
    mciName: string;
    /** sort priority (lower = shown first) */
    priority: number;
  }
> = {
  alert: {
    label: '要確認',
    color: '#C8102E',
    ink: '#A00D25',
    tint: '#FDE7EA',
    border: '#C8102E',
    badgeStyle: 'solid',
    badgeBg: '#C8102E',
    badgeFg: '#FFFFFF', // 5.9:1
    glyph: '#FFFFFF',
    onVideo: '#FF4D5E',
    icon: 'verdict-alert',
    mciName: 'alert-octagon',
    priority: 0,
  },
  caution: {
    label: '注意',
    color: '#BF7A00',
    ink: '#6B4300', // 7.7:1 on tint
    tint: '#FFF1D2',
    border: '#BF7A00',
    badgeStyle: 'outline',
    badgeBg: '#FFF1D2',
    badgeFg: '#6B4300',
    glyph: '#1A1A1A',
    onVideo: '#F2A900',
    icon: 'verdict-caution',
    mciName: 'alert',
    priority: 1,
  },
  ok: {
    label: '問題なし',
    color: '#00806A',
    ink: '#005C4B', // 7.0:1 on tint
    tint: '#E2F3EE',
    border: '#E2F3EE',
    badgeStyle: 'tint',
    badgeBg: '#E2F3EE',
    badgeFg: '#005C4B',
    glyph: '#FFFFFF',
    onVideo: '#3DDC97',
    icon: 'verdict-ok',
    mciName: 'check-circle',
    priority: 2,
  },
  unknown: {
    label: '測れない',
    color: '#6B7280',
    ink: '#374151',
    tint: '#EEF0F3',
    border: '#6B7280',
    badgeStyle: 'dashed',
    badgeBg: '#EEF0F3',
    badgeFg: '#374151',
    glyph: '#6B7280',
    onVideo: '#C9D1DA',
    icon: 'verdict-unknown',
    mciName: 'help-circle-outline',
    priority: 3,
  },
};

/** Meter zone fills (value bar vs app guide value). caution/alert are hatched so they survive grayscale/CVD. */
export const meter = {
  track: '#EBEEED',
  okZone: '#BFE3D8',
  cautionZone: { a: '#F5D28E', b: '#FBE6BC', angle: 135 },
  alertZone: { a: '#E68796', b: '#F6C6CE', angle: 45 },
  pin: '#111827',
} as const;

/** Skeleton overlay on video. Every line is drawn twice: halo first, then the line. */
export const skeleton = {
  line: '#FFFFFF',
  lineWidth: 4.5,
  halo: 'rgba(0,0,0,0.75)',
  haloWidth: 9,
  joint: '#FFFFFF',
  jointRadius: 5,
  /** dominant (hitting) arm: shoulder→elbow→wrist */
  leadArm: '#FFD400',
  leadArmWidth: 5,
  racket: '#E5E7EB',
  /** joints that the pose model could not estimate (visibility low): draw dashed + this opacity */
  lowConfidenceOpacity: 0.35,
  lowConfidenceDash: [4, 4] as const,
  /** measurement overlay (angle arc / reference line) uses verdict[v].onVideo; reference line: */
  referenceLine: '#FFFFFF',
  referenceDash: [5, 4] as const,
} as const;

/** Coach drawing pens (3 colors, chosen not to collide with skeleton white/yellow or verdict colors). */
export const coachPens = [
  { id: 'magenta', color: '#FF6BE6' },
  { id: 'cyan', color: '#4CC9F0' },
  { id: 'lime', color: '#B7F34A' },
] as const;
export const coachPenWidth = 3.5;
export const coachPenHaloWidth = 7;
export const coachPenHalo = 'rgba(0,0,0,0.6)';

/** Kinetic-chain timing chart. Single neutral hue; identity comes from row labels, never color. */
export const chainChart = {
  segments: ['pelvis', 'trunk', 'upperArm', 'forearm', 'hand'] as const,
  segmentLabels: { pelvis: '骨盤', trunk: '体幹', upperArm: '上腕', forearm: '前腕', hand: '手' },
  curve: '#163A5F',
  curveWidth: 2,
  area: '#E4ECF5',
  baseline: '#E1E5E8',
  peakInOrder: { fill: '#163A5F', text: '#FFFFFF' },
  peakOutOfOrder: { fill: '#FFF1D2', stroke: '#BF7A00', text: '#6B4300' },
  peakRadius: 11,
  impactLine: '#111827',
  laneHeight: 46,
  /** speed hand-off arrow: strokeWidth = ratio * gainArrowScale (min 2) */
  gainArrowScale: 5,
} as const;

/**
 * ラリー分析 HUD（docs/design-system.md §8）. Mirrors docs/mockups/assets/rally-hud.css.
 * Not a verdict: never use verdict colors (red/ochre/green) here. Contrast figures assume the worst case
 * (pure white video under the band at bandOverlayOpacity).
 */
export const rallyHud = {
  band: '#0E1B2A',
  /** portrait + landscape video: bands sit outside the video -> opaque. Over video (landscape / 9:16 video): 0.88 */
  bandOverlayOpacity: 0.88,
  bandOverlayMinOpacity: 0.88, // do not lower: #C9D1DA drops below 7:1 under 0.85
  divider: 'rgba(255,255,255,0.16)',
  ink: '#FFFFFF', // 17.4:1 on band, 12.3:1 worst case over video
  inkMuted: '#C9D1DA', // 11.3:1 / 7.9:1 — lightest text allowed in the HUD
  accent: '#4FD8E8', // 10.2:1 / 7.2:1 — 何球目・深い球・今の球のバー・軌道
  bar: '#7D98B3', // past balls in the last-5 chart (non-text)
  ballCurrent: '#FFD400', // ring: 今の球 / current ball on video / 相手サーブの球速
  ballPrevious: '#FFFFFF', // dot: 前の球
  deepZoneFill: 'rgba(79,216,232,0.22)',
  deepZoneHatch: '#4FD8E8', // 45° hatch, so the zone survives grayscale
  trajectory: { color: '#4FD8E8', width: 3, halo: 'rgba(0,0,0,0.6)', haloWidth: 7, lostDash: [2, 5] as const, lostColor: '#C9D1DA' },
  tagOnVideo: { bg: 'rgba(14,27,42,0.9)', rule: '#4FD8E8', ruleWidth: 3, fontSize: 13, height: 22 },
  /** unmeasured speed: show '—' (em dash) in inkMuted; bars become a dashed baseline; boxes get dashed borders */
  noValue: '—',
  layout: {
    portrait: { topBand: 64, bottomBand: 132, sideInset: 0 },
    landscape: { topBand: 56, bottomBand: 104, sideInset: 44 },
    columnsTop: [58, 124, 1, 1], // px, px, fr, fr
    columnsBottom: [100, 1, 136],
  },
  type: {
    label: { fontSize: 13, lineHeight: 16, fontWeight: '700' as const },
    bigNumber: { fontSize: 30, lineHeight: 30, fontWeight: '800' as const, fontStyle: 'italic' as const },
    word: { fontSize: 20, lineHeight: 30, fontWeight: '800' as const }, // フォア・クロス（5文字以上は16）
    wordLong: { fontSize: 16, lineHeight: 30, fontWeight: '800' as const },
    unit: { fontSize: 13, fontWeight: '700' as const, fontStyle: 'italic' as const },
    barValue: { fontSize: 15, lineHeight: 18, fontWeight: '800' as const, fontStyle: 'italic' as const },
  },
  /** coach pens allowed on rally screens (cyan pen collides with the trajectory accent) */
  coachPenIds: ['magenta', 'lime'] as const,
} as const;

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const radius = { sm: 6, md: 10, lg: 16, xl: 20, pill: 999 } as const;

/** Minimum touch target (outdoor, gloves/sweaty hands): 44pt; primary actions 52pt; frame-step controls 52–64pt. */
export const touch = { min: 44, primary: 52, playButton: 64 } as const;

export const fontFamily = {
  // RN: undefined = system font (Hiragino Sans on iOS, Noto Sans CJK JP on Android)
  base: undefined as string | undefined,
  /** use with fontVariant for numbers so values do not jitter while scrubbing */
  numericVariant: ['tabular-nums'] as const,
};

/** Type scale (pt). Body never below 15; 13 only for captions/axis ticks; 12 only for tags. */
export const typography = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '800' as const },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700' as const },
  heading: { fontSize: 18, lineHeight: 25, fontWeight: '700' as const },
  subheading: { fontSize: 16, lineHeight: 22, fontWeight: '700' as const },
  body: { fontSize: 16, lineHeight: 26, fontWeight: '400' as const },
  bodySmall: { fontSize: 15, lineHeight: 23, fontWeight: '400' as const },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '700' as const },
  meta: { fontSize: 14, lineHeight: 21, fontWeight: '400' as const },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
  tag: { fontSize: 12, lineHeight: 18, fontWeight: '700' as const },
  value: { fontSize: 22, lineHeight: 26, fontWeight: '800' as const },
  button: { fontSize: 17, lineHeight: 22, fontWeight: '700' as const },
} as const;

/** 24x24 SVG path data for verdict icons (render shape with verdict.color, glyph with verdict.glyph). */
export const iconPaths = {
  'verdict-ok': {
    shape: 'M12 1a11 11 0 1 0 0 22a11 11 0 1 0 0-22z',
    glyph: 'M6.8 12.4l3.4 3.4 7-7.2', // stroke 2.6, round caps
  },
  'verdict-caution': {
    shape: 'M12 1.8L23 21.5H1z',
    glyph: 'M12 8.5v6.2 M12 17.2v2', // stroke 2.6 (dot drawn as short line)
  },
  'verdict-alert': {
    shape: 'M7.4 1h9.2L23 7.4v9.2L16.6 23H7.4L1 16.6V7.4z',
    glyph: 'M12 6v7.5 M12 16.6v1.8', // stroke 2.8
  },
  'verdict-unknown': {
    shape: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z', // stroke 2, dash [3.2, 2.4], no fill
    glyph: 'M9.3 9.3a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.8v.6 M12 16.6v1.6',
  },
} as const;

/** Display order (product-spec S08): 要確認 → 注意 → 問題なし → 測れない. */
export const verdictOrder: Verdict[] = ['alert', 'caution', 'ok', 'unknown'];

export const theme = {
  colors,
  verdict,
  verdictOrder,
  meter,
  skeleton,
  coachPens,
  chainChart,
  rallyHud,
  spacing,
  radius,
  touch,
  typography,
  fontFamily,
  iconPaths,
} as const;

export default theme;
