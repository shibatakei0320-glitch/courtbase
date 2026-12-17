/**
 * S28 受け取った側（と送った側のスレッド）のラリー表示：まとめ・着地点の図・球ごとのリスト・静止画・着地点の再生。
 * 動画は共有されない。球をタップすると「この球についてコメント」（コメントに球のチップが付く）。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import type { RallyShareDetail } from '@/api/types';
import { rally as copy, fmt } from '@/copy/ja';
import { clock, shotFromShared, type Landing } from '@/lib/rallyView';
import type { Shot } from '@/rally';
import { colors, radius, rallyHud, spacing, typography } from '@/theme';

import { CourtMap } from './courtMap';
import { RallySummaryPanel, ShotList } from './rallyPanels';
import { Button, Card, H2, Meta, Notice } from './ui';

export function rallyShotsOf(detail: RallyShareDetail): Shot[] {
  return (detail.result.shots ?? []).map(shotFromShared);
}

export function RallyShareTop({
  detail,
  isCoach,
  onComment,
  onOpenStill,
}: {
  detail: RallyShareDetail;
  isCoach: boolean;
  /** 球を選んだ：コメントにその球のチップを付ける */
  onComment: (s: Shot) => void;
  onOpenStill: (t: number) => void;
}) {
  const shots = useMemo(() => rallyShotsOf(detail), [detail]);
  const sm = detail.result.summary;
  return (
    <View style={{ gap: spacing.md }}>
      <Card>
        <H2>{copy.s28.summaryHeading}</H2>
        <Notice>{copy.s28.noVideo}</Notice>
        {detail.note ? (
          <View style={{ backgroundColor: colors.memberTint, borderRadius: radius.md, padding: spacing.md }}>
            <Text style={[typography.body, { color: colors.ink }]}>{detail.note}</Text>
          </View>
        ) : null}
      </Card>
      <LandingReplay shots={shots} />
      <RallySummaryPanel summary={sm} shots={shots} onPressShot={(seq) => { const s = shots.find((x) => x.seq === seq); if (s) onComment(s); }} />
      <Card>
        <H2>{copy.s25.title}</H2>
        <Meta>{copy.s28.commentOnShot}</Meta>
        <ShotList shots={shots} onPress={onComment} limit={12} />
      </Card>
      <Card>
        <H2>{copy.s27.items.stills}</H2>
        {detail.stills.length === 0 ? <Meta>{copy.s28.noStills}</Meta> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {detail.stills.map((s) => (
            <Pressable key={s.id ?? s.t} accessibilityRole="button" onPress={() => onOpenStill(s.t)} style={{ alignItems: 'center', gap: 2 }}>
              <Image source={{ uri: `data:image/jpeg;base64,${s.jpegBase64}` }} style={{ width: 120, height: 68, borderRadius: radius.sm, backgroundColor: colors.videoBg }} />
              <Text style={[typography.caption, { color: colors.ink2 }]}>{clock(s.t)}</Text>
            </Pressable>
          ))}
        </View>
      </Card>
      {isCoach ? <Notice>{copy.s28.coachHint}</Notice> : null}
    </View>
  );
}

/** 着地点を打った順に1つずつ点灯（間隔は記録どおり。長い間は 1.5 秒に縮める） */
function LandingReplay({ shots }: { shots: Shot[] }) {
  const self = shots.filter((s) => s.by === 'self' && s.bounce && s.bounce.y > 0);
  const [n, setN] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const play = () => {
    if (timer.current) clearTimeout(timer.current);
    const step = (i: number) => {
      setN(i);
      if (i >= self.length) return;
      const gap = i > 0 ? Math.min(1.5, Math.max(0.3, self[i].t - self[i - 1].t)) : 0.4;
      timer.current = setTimeout(() => step(i + 1), gap * 1000);
    };
    step(0);
  };
  const shown = n == null ? self : self.slice(0, n);
  const landings: Landing[] = shown.map((s, i) => ({
    seq: s.seq,
    playerShotNo: s.playerShotNo,
    x: s.bounce!.x,
    y: s.bounce!.y,
    current: n != null && i === shown.length - 1,
    deep: s.deep,
    inCourt: s.inCourt,
    type: s.type,
  }));
  const cur = n != null && shown.length ? shown[shown.length - 1] : null;
  return (
    <Card>
      <H2>{copy.s26.landing.title}</H2>
      <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
        <View style={{ backgroundColor: rallyHud.band, borderRadius: radius.md, padding: 6 }}>
          <CourtMap width={120} height={240} landings={landings} />
        </View>
        <View style={{ flex: 1, gap: spacing.sm }}>
          <Button kind="secondary" title={copy.s28.landingReplay} onPress={play} disabled={!self.length} />
          <Meta>{copy.s28.landingReplayHelp}</Meta>
          {cur?.playerShotNo != null ? <Text style={[typography.subheading, { color: colors.ink }]}>{fmt(copy.s28.shotChip, { n: cur.playerShotNo })}</Text> : null}
        </View>
      </View>
    </Card>
  );
}
