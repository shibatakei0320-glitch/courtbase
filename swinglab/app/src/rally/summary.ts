/**
 * ラリー全体のまとめ（rally-spec.md §4.6・§4.7）。
 * 打球数は数えるだけで、上限・目安・判定は付けない（研究部§8.2）。
 * 打球の検出が確かでないラリー（quality 'low'、球の lowQuality）の球は、数・球速・深い球・コース・直近5球に入れない
 * （品質チェック RA-2）。その数と、参考に出せる着地点の数だけを lowQuality に入れる。
 */
import { DEFAULT_RALLY_CONFIG, type RallyConfig } from './config';
import type { RallySegment, RallySummary, Shot, ShotStroke } from './types';

function avg(xs: number[]): number | null {
  return xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null;
}

/** 再生位置 untilT（秒）までに絞ると「直近5球」を再生に合わせて出せる */
export function summarizeRally(shots: Shot[], rallies: RallySegment[], config: RallyConfig = DEFAULT_RALLY_CONFIG, untilT = Infinity): RallySummary {
  const all = shots.filter((s) => s.t <= untilT);
  const upto = all.filter((s) => !s.lowQuality);
  const self = upto.filter((s) => s.by === 'self');
  const opp = upto.filter((s) => s.by === 'opponent');
  const minN = config.summary.minSpeedShotsForAverage;

  const byType = { serve: 0, forehand: 0, backhand_one: 0, backhand_two: 0, other: 0 };
  for (const s of self) {
    if (s.type) byType[s.type]++;
    else byType.other++;
  }

  const measured = self.filter((s) => s.speedKmh != null);
  const speeds = measured.map((s) => s.speedKmh!);
  let maxShot: Shot | null = null;
  for (const s of measured) if (!maxShot || s.speedKmh! > maxShot.speedKmh!) maxShot = s;
  const speedByType: Partial<Record<ShotStroke, number | null>> = {};
  for (const t of ['serve', 'forehand', 'backhand_one', 'backhand_two'] as ShotStroke[]) {
    const xs = measured.filter((s) => s.type === t).map((s) => s.speedKmh!);
    if (xs.length) speedByType[t] = xs.length >= minN ? avg(xs) : null;
  }

  // 深い球：分母は着地点が取れて相手コートに落ちた自分の打球（サーブ・ネット・明らかな外を除く）＝ deep が null でない球
  const deepOf = self.filter((s) => s.deep != null);
  const deepCount = deepOf.filter((s) => s.deep).length;

  const course = { cross: 0, straight: 0, center: 0, unknown: 0 };
  for (const s of self) {
    if (s.type === 'serve') continue;
    if (s.course) course[s.course]++;
    else course.unknown++;
  }

  const oppServes = opp.filter((s) => s.type === 'serve' && s.speedKmh != null).map((s) => s.speedKmh!);

  const recent = self
    .filter((s) => s.playerShotNo != null)
    .slice(-config.summary.recentCount)
    .map((s) => ({ seq: s.seq, playerShotNo: s.playerShotNo!, speedKmh: s.speedKmh }));

  const started = rallies.filter((r) => r.start <= untilT);
  const rs = started.filter((r) => r.quality !== 'low');
  const low = all.filter((s) => s.lowQuality);
  return {
    selfShots: self.length,
    selfShotsByType: byType,
    opponentShots: opp.length,
    rallyCount: rs.length,
    longestRally: rs.reduce((m, r) => Math.max(m, r.shotCount), 0),
    speed: {
      avgKmh: speeds.length >= minN ? avg(speeds) : null,
      maxKmh: maxShot ? maxShot.speedKmh : null,
      maxShotSeq: maxShot ? maxShot.seq : null,
      measured: measured.length,
      total: self.length,
    },
    speedByType,
    deep: { count: deepCount, of: deepOf.length, ratio: deepOf.length ? Math.round((deepCount / deepOf.length) * 1000) / 1000 : null },
    course,
    opponentServeAvgKmh: avg(oppServes),
    opponentServeMeasured: oppServes.length,
    recent,
    lowQuality: { rallies: started.length - rs.length, landings: low.filter((s) => s.by === 'self' && s.bounce).length },
  };
}
