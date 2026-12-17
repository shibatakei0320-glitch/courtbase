/**
 * ラリー分析の画面（S24〜S28）の表示用の値（純粋な関数。単体テストあり）。
 * エンジン（src/rally）の結果を、再生位置に合わせた HUD の値・一覧の行・共有の本文に直す。
 * 文言は copy/ja.ts の `rally` を使う。エンジンの理由コードと文言の理由コードの対応は、ここで型として確かめる。
 */
import { rally as copy, fmt } from '../copy/ja';
import {
  applyRallyQuality,
  cameraAt,
  COURT,
  courtCornersAt,
  DEFAULT_RALLY_CONFIG,
  frameImagePoint,
  summarizeRally,
  type CameraTrack,
  type CourtFailReason,
  type CourtFit,
  type Homography,
  type MissingField,
  type MissingReason,
  type RallyEngineResult,
  type RallySegment,
  type RallySummary,
  type Shot,
  type ShotStroke,
} from '../rally';

// ───────── 文言の理由コードとエンジンの理由コードの突き合わせ（型で確かめる） ─────────
/** エンジンの MissingReason がすべて文言にある（足りなければ tsc が落ちる） */
export const MISSING_REASON_TEXT: Record<MissingReason, string> = copy.missingReasonText;
export const MISSING_REASON_SHORT: Record<MissingReason, string> = copy.missingReasonShort;
/** CourtFailReason は文言側と同じ集合（どちらかが増えたら tsc が落ちる） */
export const COURT_FAIL_HINT: Record<CourtFailReason, string> = copy.s22.courtFailHint;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type CopyCourtReason = keyof typeof copy.s22.courtFailHint;
const courtReasonsMatch: Same<CopyCourtReason, CourtFailReason> = true;
void courtReasonsMatch;

// ───────── 保存する形（rally-spec §6.2、端末の中だけ） ─────────
/** 軌跡の重ね描き用に間引いたボールの位置：[フレーム, x, y, 補間なら1]（x・y は解析フレームの正規化座標、小数4桁） */
export type TrailPoint = [number, number, number, 0 | 1];

export type RallyCore = {
  engineVersion: string;
  fps: number;
  /** 解析フレームの大きさ（px） */
  width: number;
  height: number;
  court: {
    source: 'auto' | 'manual';
    type: 'singles';
    corners: [number, number][] | null;
    excludedRanges: { start: number; end: number; reason: 'camera_moved' }[];
  };
  rallies: RallySegment[];
  shots: Shot[];
  summary: RallySummary;
  trail: TrailPoint[];
  /**
   * 再生中の重ね描き用（端末の中だけ。共有には送らない）。trail・detail の画像座標は「基準の座標」なので、
   * 再生時刻のカメラ（frameImagePoint）でそのコマの座標に直して描く。これより前に保存した記録には無い（固定のカメラとして描く）。
   */
  view?: { fit: CourtFit; camera?: StoredCamera };
};

const r4 = (x: number) => Math.round(x * 10000) / 10000;
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** エンジンの結果から、端末に保存する分だけを取り出す（ボールの全候補・骨格は保存しない） */
export function coreOf(res: RallyEngineResult): RallyCore {
  const W = res.width || 1;
  const H = res.height || 1;
  const trail: TrailPoint[] = [];
  res.track.points.forEach((p, i) => {
    if (p) trail.push([i, r4(p.x / W), r4(p.y / H), p.interpolated ? 1 : 0]);
  });
  const fit = res.court.result.fit;
  return {
    engineVersion: res.engineVersion,
    fps: res.fps,
    width: res.width,
    height: res.height,
    court: { source: fit?.source ?? 'auto', type: 'singles', corners: res.court.corners, excludedRanges: res.court.excludedRanges },
    rallies: res.rallies,
    shots: res.shots,
    summary: res.summary,
    trail,
    ...(fit?.H?.length === 9 && fit.Hinv && fit.corners ? { view: { fit: roundFit(fit), ...(res.camera ? { camera: packCamera(res.camera) } : {}) } } : {}),
  };
}

/**
 * 前の版（rally-0.1.0）のエンジンで保存した記録を、品質チェック第1回の条件で見直す（端末の中の表示だけ。保存は変えない）。
 * - 最初のバウンドが受ける側のコートに落ちていない球の球速を「—」（理由 net）にする。
 * - ラリーごとの品質（同じ側の打球が続く割合）を付け、まとめを数え直す。
 * 時間の下限・信頼度・飛行時間の上限は、解析し直さないと反映できない（新しく解析した記録だけ）。
 */
export function upgradeCore<T extends Pick<RallyCore, 'engineVersion' | 'rallies' | 'shots' | 'summary'>>(core: T): T {
  if (core.rallies.every((r) => r.quality != null) && core.summary.lowQuality) return core;
  const shots = core.shots.map((s): Shot => {
    if (s.speedKmh == null || !s.bounce) return s;
    const wrongSide = s.by === 'self' ? s.bounce.y <= 0 : s.bounce.y >= 0;
    if (!wrongSide) return s;
    return { ...s, speedKmh: null, speedConfidence: null, missing: [...s.missing.filter((m) => m.field !== 'speedKmh'), { field: 'speedKmh', reason: 'net' }] };
  });
  const q = applyRallyQuality(shots, core.rallies, DEFAULT_RALLY_CONFIG);
  return { ...core, shots: q.shots, rallies: q.rallies, summary: summarizeRally(q.shots, q.rallies, DEFAULT_RALLY_CONFIG) };
}

// ───────── 表示の部品 ─────────
export function speedText(kmh: number | null | undefined): string {
  return kmh == null ? copy.dash : fmt(copy.speed.value, { kmh: Math.round(kmh) });
}

/** ショットの種類（リターンは「リターン（フォア）」の形）。出せないときは null */
export function shotTypeText(s: Pick<Shot, 'type' | 'isReturn'>): string | null {
  const base = s.type ? copy.shotType[s.type] : null;
  if (s.isReturn) return base ? fmt(copy.returnWith, { stroke: base }) : copy.returnOnly;
  return base;
}

export function courseText(s: Pick<Shot, 'course'>): string | null {
  return s.course ? copy.course[s.course] : null;
}

/** その値が出せなかった理由（なければ、同じ球のほかの理由） */
export function reasonFor(s: Pick<Shot, 'missing'>, field: MissingField): MissingReason | null {
  return s.missing.find((m) => m.field === field)?.reason ?? null;
}

// ───────── 再生位置に合わせた HUD ─────────
export type RecentSlot =
  | { kind: 'shot'; playerShotNo: number; seq: number; speedKmh: number | null; current: boolean }
  /** まだ打っていない球（番号と細い実線の基線だけ。「—」は出さない） */
  | { kind: 'future'; playerShotNo: number }
  /** その番号の球が動画にない */
  | { kind: 'empty' };

export type Landing = {
  seq: number;
  playerShotNo: number | null;
  x: number;
  y: number;
  current: boolean;
  deep: boolean | null;
  inCourt: Shot['inCourt'];
  type: ShotStroke | null;
  /** 打った球をうまく見分けられなかったラリーの球（着地点は参考） */
  reference?: boolean;
};

/** 自分の打球の着地点（相手コートに落ちた球）。見分けられなかったラリーの球は reference */
export function landingOf(s: Shot, current = false): Landing {
  return { seq: s.seq, playerShotNo: s.playerShotNo, x: s.bounce!.x, y: s.bounce!.y, current, deep: s.deep, inCourt: s.inCourt, type: s.type, ...(s.lowQuality ? { reference: true } : {}) };
}

/** 打った球をうまく見分けられなかったラリーの数（球の lowQuality から数える。受け取った共有でも同じ） */
export function lowQualityRallyCount(shots: Pick<Shot, 'rally' | 'lowQuality'>[]): number {
  return new Set(shots.filter((s) => s.lowQuality).map((s) => s.rally)).size;
}

/** すべてのラリーが見分けられなかった（何球目・打球数・球速をどこにも出さない） */
export function allRalliesLow(shots: Pick<Shot, 'lowQuality'>[]): boolean {
  return shots.length > 0 && shots.every((s) => s.lowQuality);
}

export type HudModel = {
  /** 再生位置の直前の自分の打球（なければ null：上の帯は「—」） */
  current: Shot | null;
  /** 再生位置の直前の打球（相手を含む） */
  latest: Shot | null;
  /** 相手の打球のときの札（相手の打球の後、次の打球まで） */
  opponent: { shot: Shot; label: string; speed: string; flight: string | null } | null;
  deep: { count: number; of: number };
  recent: RecentSlot[];
  /** 再生位置までの自分の打球の着地点（相手コート） */
  landings: Landing[];
  summary: RallySummary;
  /** 再生位置の球が、打った球をうまく見分けられなかったラリーの球（何球目・球速・種類・コースは「—」、着地点は参考） */
  lowQuality: boolean;
  /** 読み上げ用 */
  a11y: string;
};

export function lastShotAt<T extends Pick<Shot, 't'>>(shots: T[], t: number, eps = 1e-6): T | null {
  let found: T | null = null;
  for (const s of shots) if (s.t <= t + eps) found = s;
  return found;
}

export function hudAt(core: Pick<RallyCore, 'shots' | 'rallies'>, t: number, recentCount = DEFAULT_RALLY_CONFIG.summary.recentCount): HudModel {
  const shots = core.shots;
  const self = shots.filter((s) => s.by === 'self');
  const current = lastShotAt(self, t);
  const latest = lastShotAt(shots, t);
  const summary = summarizeRally(shots, core.rallies, DEFAULT_RALLY_CONFIG, t + 1e-6);

  let opponent: HudModel['opponent'] = null;
  if (latest && latest.by === 'opponent') {
    const type = latest.type === 'serve' ? copy.shotType.serve : null;
    opponent = {
      shot: latest,
      label: type ? fmt(copy.s24.opponentWithType, { type }) : copy.s24.opponent,
      speed: speedText(latest.speedKmh),
      flight: latest.flightSec != null ? fmt(copy.speed.flightShort, { sec: latest.flightSec.toFixed(2) }) : null,
    };
  }

  // 直近5球：今の球を右寄りに置き、まだ打っていない球は右に番号だけ（design-system 8.7）。
  // 見分けられなかったラリーの球には番号がないので、番号のある球だけで並べる
  const numbered = self.filter((s) => s.playerShotNo != null);
  const lastNumbered = lastShotAt(numbered, t);
  const n = lastNumbered?.playerShotNo ?? 0;
  const totalSelf = numbered.reduce((m, s) => Math.max(m, s.playerShotNo!), 0);
  const first = Math.max(1, n - recentCount + 1);
  const recent: RecentSlot[] = [];
  for (let no = first; no < first + recentCount; no++) {
    const s = numbered.find((x) => x.playerShotNo === no);
    if (!s || no > totalSelf) recent.push({ kind: 'empty' });
    else if (no > n) recent.push({ kind: 'future', playerShotNo: no });
    else recent.push({ kind: 'shot', playerShotNo: no, seq: s.seq, speedKmh: s.speedKmh, current: no === n && s === current });
  }

  const landings: Landing[] = self
    .filter((s) => s.t <= t + 1e-6 && s.bounce && s.bounceT != null && s.bounceT <= t + 1e-6 && s.bounce.y > 0)
    .map((s) => landingOf(s, s === current));

  const lowQuality = !!(latest ?? current)?.lowQuality;
  return { current, latest, opponent, deep: { count: summary.deep.count, of: summary.deep.of }, recent, landings, summary, lowQuality, a11y: hudA11y(current, summary) };
}

function hudA11y(s: Shot | null, sm: RallySummary): string {
  if (!s) return copy.s24.beforeFirst;
  if (s.lowQuality) return `${copy.quality.hudShort}。${copy.quality.rallyNote}`;
  const none = copy.s24.a11yNoValue;
  const top = fmt(copy.s24.a11yTop, {
    n: s.playerShotNo ?? '',
    type: shotTypeText(s) ?? none,
    speed: s.speedKmh != null ? fmt(copy.speed.a11y, { kmh: s.speedKmh }) : none,
    course: courseText(s) ?? none,
  });
  return `${top}。${copy.s24.deepLabel} ${fmt(copy.deep.value, { count: sm.deep.count, of: sm.deep.of })}`;
}

// ───────── 前の球・次の球 ─────────
/** 打点の少し前に飛ぶ（秒） */
export const JUMP_LEAD_SEC = 0.6;

export function jumpTimeOf(s: Pick<Shot, 't'>): number {
  return Math.max(0, s.t - JUMP_LEAD_SEC);
}

/** dir=1 次の球、-1 前の球。scope='self' は自分の打球だけ */
export function neighborShot(shots: Shot[], t: number, dir: 1 | -1, scope: 'self' | 'all'): Shot | null {
  const list = scope === 'self' ? shots.filter((s) => s.by === 'self') : shots;
  const eps = 0.05;
  if (dir === 1) return list.find((s) => jumpTimeOf(s) > t + eps) ?? null;
  let found: Shot | null = null;
  for (const s of list) if (jumpTimeOf(s) < t - eps) found = s;
  // 今の球の打点の前（ジャンプ直後）にいるときは、もう1つ前へ
  return found;
}

// ───────── 軌跡（動画の上） ─────────
/**
 * 今の打球の軌跡（打点のフレーム→今のフレーム）。直近 windowSec 秒に絞る。
 * 見えている点の続きは実線、補間した点の区間は点線（design-system 8.6）。
 */
export function trailSegments(trail: TrailPoint[], fromFrame: number, toFrame: number, fps: number, windowSec = 1.5): { solid: boolean; pts: [number, number][] }[] {
  const lo = Math.max(fromFrame, toFrame - Math.round(windowSec * fps));
  const out: { solid: boolean; pts: [number, number][] }[] = [];
  let prevFrame = -Infinity;
  for (const [f, x, y, interp] of trail) {
    if (f < lo || f > toFrame) continue;
    const solid = interp === 0;
    const last = out[out.length - 1];
    const gap = f - prevFrame > 3;
    if (!last || last.solid !== solid || gap) {
      const seg = { solid, pts: [] as [number, number][] };
      // 線をつなげる（区切りの点を両方に入れる）
      if (last && !gap) seg.pts.push(last.pts[last.pts.length - 1]);
      out.push(seg);
    }
    out[out.length - 1].pts.push([x, y]);
    prevFrame = f;
  }
  return out.filter((s) => s.pts.length >= 2);
}

/** 今のフレームのボールの位置（正規化座標）。無ければ null */
export function ballAt(trail: TrailPoint[], frame: number): [number, number] | null {
  for (let i = trail.length - 1; i >= 0; i--) {
    const [f, x, y] = trail[i];
    if (f === frame || (f < frame && frame - f <= 1)) return [x, y];
    if (f < frame) break;
  }
  return null;
}

// ───────── 球ごと（S25） ─────────
export type ShotRow = {
  shot: Shot;
  title: string;
  speed: string;
  speedReason: MissingReason | null;
  typeReason: MissingReason | null;
  courseReason: MissingReason | null;
  flight: string | null;
  outside: boolean;
};

export function shotRow(s: Shot): ShotRow {
  const type = shotTypeText(s);
  const course = courseText(s);
  const parts = s.by === 'opponent' ? [copy.hitter.opponent, ...(type ? [type] : [])] : [type ?? copy.dash, ...(course ? [course] : [])];
  return {
    shot: s,
    // 見分けられなかったラリーの球：種類・コースの代わりに「参考（着地点のみ）」
    title: s.lowQuality ? (s.by === 'opponent' ? `${copy.hitter.opponent} · ${copy.quality.rowTitle}` : copy.quality.rowTitle) : parts.join(' · '),
    speed: speedText(s.speedKmh),
    speedReason: s.speedKmh == null ? reasonFor(s, 'speedKmh') : null,
    typeReason: s.by === 'self' && !s.type && !s.lowQuality ? reasonFor(s, 'type') : null,
    courseReason: s.by === 'self' && s.type !== 'serve' && !s.course && !s.lowQuality ? reasonFor(s, 'course') : null,
    flight: s.flightSec != null ? fmt(copy.speed.flightShort, { sec: s.flightSec.toFixed(2) }) : null,
    outside: s.inCourt === 'out',
  };
}

export function filterShots(shots: Shot[], scope: 'self' | 'all', type: ShotStroke | null): Shot[] {
  return shots.filter((s) => (scope === 'all' || s.by === 'self') && (!type || s.type === type));
}

// ───────── まとめ（S26） ─────────
export function percent(count: number, of: number): number | null {
  return of > 0 ? Math.round((count / of) * 100) : null;
}

/** 10分割のバーの塗る数 */
export function deepTicks(count: number, of: number): number {
  return of > 0 ? Math.round((count / of) * 10) : 0;
}

// ───────── 共有（rally-spec §6.3） ─────────
export type SharedShot = Omit<Shot, 'detail' | 'bounceT'>;
export type RallySharePayload = {
  engineVersion: string;
  fps: number;
  court: { source: 'auto' | 'manual'; type: 'singles' };
  rallies: Pick<RallySegment, 'index' | 'start' | 'end' | 'shotCount' | 'quality'>[];
  shots: SharedShot[];
  summary: {
    selfShots: number;
    selfShotsByType: RallySummary['selfShotsByType'];
    opponentShots: number;
    rallyCount: number;
    longestRally: number;
    speed: { avgKmh: number | null; maxKmh: number | null; maxShotSeq: number | null; measured: number; total: number };
    deep: { count: number; of: number };
    course: RallySummary['course'];
    opponentServeAvgKmh: number | null;
  };
};

export const MAX_SHARED_SHOTS = 600;

const pt = (p: { x: number; y: number } | null) => (p ? { x: r2(p.x), y: r2(p.y) } : null);

/** 送る形に直す：画面の座標（court.corners）・軌跡・骨格・エンジンの内部の値は入れない */
export function rallySharePayload(core: Pick<RallyCore, 'engineVersion' | 'fps' | 'court' | 'rallies' | 'shots' | 'summary'>): RallySharePayload {
  const sm = core.summary;
  return {
    engineVersion: core.engineVersion,
    fps: core.fps,
    court: { source: core.court.source, type: 'singles' },
    rallies: core.rallies.map((r) => ({ index: r.index, start: r3(r.start), end: r3(r.end), shotCount: r.shotCount, ...(r.quality === 'low' ? { quality: 'low' as const } : {}) })),
    shots: core.shots.slice(0, MAX_SHARED_SHOTS).map((s) => ({
      seq: s.seq,
      rally: s.rally,
      orderInRally: s.orderInRally,
      by: s.by,
      playerShotNo: s.playerShotNo,
      t: r3(s.t),
      flightSec: s.flightSec == null ? null : r2(s.flightSec),
      type: s.type,
      isReturn: s.isReturn,
      hitPos: pt(s.hitPos),
      bounce: pt(s.bounce),
      speedKmh: s.speedKmh,
      speedConfidence: s.speedConfidence,
      course: s.course,
      deep: s.deep,
      inCourt: s.inCourt,
      missing: s.missing.map((m) => ({ field: m.field, reason: m.reason })),
      ...(s.lowQuality ? { lowQuality: true } : {}),
    })),
    summary: {
      selfShots: sm.selfShots,
      selfShotsByType: sm.selfShotsByType,
      opponentShots: sm.opponentShots,
      rallyCount: sm.rallyCount,
      longestRally: sm.longestRally,
      speed: { ...sm.speed },
      deep: { count: sm.deep.count, of: sm.deep.of },
      course: sm.course,
      opponentServeAvgKmh: sm.opponentServeAvgKmh,
    },
  };
}

/** 受け取った共有の球を、画面の部品（Shot を受け取るもの）で描けるようにする */
export function shotFromShared(s: SharedShot): Shot {
  return {
    ...s,
    bounceT: s.flightSec != null ? s.t + s.flightSec : null,
    detail: {
      side: s.by === 'self' ? 'near' : 'far',
      hitFrame: 0,
      hitImage: { x: 0, y: 0 },
      bounceImage: null,
      distanceM: null,
      hitSigmaM: null,
      bounceSigmaM: null,
      flightSigmaSec: null,
      relError: null,
      trackedPoints: 0,
      expectedPoints: 0,
      hitConfidence: 0,
      bounceConfidence: null,
      typeConfidence: null,
      rawSpeedKmh: null,
    },
  };
}

/** コメントの球のチップ：時刻 t の球（共有の t は 0.001 秒に丸めてある） */
export function shotAtTime<T extends Pick<Shot, 't'>>(shots: T[], t: number | null | undefined): T | null {
  if (t == null) return null;
  return shots.find((s) => Math.abs(s.t - t) < 0.002) ?? null;
}

export function shotChip(s: Pick<Shot, 'by' | 'playerShotNo' | 'rally' | 'orderInRally'>): string {
  return s.by === 'self' && s.playerShotNo != null
    ? fmt(copy.s28.shotChip, { n: s.playerShotNo })
    : fmt(copy.s28.opponentChip, { rally: s.rally, order: s.orderInRally });
}

// ───────── 一覧の行（S02・S14） ─────────
export function homeRowText(sm: Pick<RallySummary, 'selfShots' | 'deep'> & { lowQuality?: RallySummary['lowQuality'] }): string {
  // 打った球を見分けられたラリーが無い（すべて参考）：打球数・深い球の数は出さない
  if (sm.selfShots === 0 && sm.lowQuality && sm.lowQuality.rallies > 0) return copy.quality.homeRow;
  return sm.deep.of > 0 ? fmt(copy.home.row, { shots: sm.selfShots, deep: sm.deep.count, of: sm.deep.of }) : fmt(copy.home.rowNoDeep, { shots: sm.selfShots });
}

// ───────── 「この1球のフォームを見る」（rally-spec §5） ─────────
export const SWING_CLIP_BEFORE = 1.5;
export const SWING_CLIP_AFTER = 1.0;

/** 打点の前後の範囲（元の動画の秒）。rangeStart は解析範囲の始まり */
export function swingClipRange(hitT: number, rangeStart: number, duration: number): { start: number; end: number } {
  const center = rangeStart + hitT;
  const start = Math.max(0, center - SWING_CLIP_BEFORE);
  const end = Math.min(duration > 0 ? duration : Infinity, center + SWING_CLIP_AFTER);
  return { start: r3(start), end: r3(Math.max(start + 0.5, end)) };
}

/** 解析をはじめた後に止めるかの判定（rally-spec S22） */
export type RallyOutcome =
  | { ok: true }
  | { ok: false; code: 'courtNotFound'; reason: CourtFailReason }
  | { ok: false; code: 'cameraMovedTooMuch' | 'noRally' | 'ballNotTracked' };

export function rallyOutcome(res: Pick<RallyEngineResult, 'court' | 'shots' | 'track'>, duration: number): RallyOutcome {
  const fit = res.court.result.fit;
  if (!fit) return { ok: false, code: 'courtNotFound', reason: res.court.result.reason ?? 'no_model_fit' };
  const excluded = res.court.excludedRanges.reduce((a, r) => a + (r.end - r.start), 0);
  if (duration > 0 && excluded > duration / 2) return { ok: false, code: 'cameraMovedTooMuch' };
  const seen = res.track.points.filter((p) => p && !p.interpolated).length;
  if (res.track.points.length > 0 && seen < Math.max(10, res.track.points.length * 0.03)) return { ok: false, code: 'ballNotTracked' };
  if (!res.shots.length) return { ok: false, code: 'noRally' };
  return { ok: true };
}

/** 範囲（秒）の表示 0:42〜0:51 */
export function clock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ───────── 四隅タップ（S23） ─────────
type P2 = { x: number; y: number };
/** ダブルスの四隅からシングルスへ：ベースラインに沿って片側 1.37m / 10.97m 内側へ */
export const DOUBLES_INSET = (10.97 - 8.23) / 2 / 10.97;

/** 4点（手前左・手前右・奥右・奥左、正規化座標）がコートの形（凸で、左右の順と奥が上）になっているか */
export function cornersShapeOk(p: P2[]): boolean {
  if (p.length !== 4) return false;
  const [nl, nr, fr, fl] = p;
  if (!(nl.x < nr.x && fl.x < fr.x)) return false;
  if (!(fl.y < nl.y && fr.y < nr.y)) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = p[i];
    const b = p[(i + 1) % 4];
    const d = p[(i + 2) % 4];
    const cr = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x);
    if (Math.abs(cr) < 1e-9) return false;
    const s = Math.sign(cr);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

export function doublesToSingles(p: P2[]): P2[] {
  const lerp = (a: P2, b: P2, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const [nl, nr, fr, fl] = p;
  return [lerp(nl, nr, DOUBLES_INSET), lerp(nr, nl, DOUBLES_INSET), lerp(fr, fl, DOUBLES_INSET), lerp(fl, fr, DOUBLES_INSET)];
}

// ───────── カメラの動き・カット（再生時刻のカメラで重ね描く） ─────────
/**
 * 保存用のカメラの動き。frames は [t, 追えたら1, H の9要素]（H はコート座標 → そのコマの解析フレームの px）。
 * 前に残したコマからコートの四隅が CAMERA_KEEP_PX 以上動いたコマ・追えた/追えないが変わったコマ・区間の始まりだけを残す
 * （止まっている間は1つで足りる。cameraAt はその時刻より前で最後のコマを使うので、間引いても描く位置は KEEP_PX 以内）。
 */
export type StoredCamera = {
  frames: number[][];
  maxMovePx: number;
  lostSec: number;
  /** 場面の切り替え（カット・撮る位置の変更）で区間が分かれたときだけ。start は秒 */
  segments?: { start: number; courtH: Homography }[];
};

/** 間引きの許容（解析フレームの px） */
export const CAMERA_KEEP_PX = 0.4;
/** これより大きく動いたら「カメラの動きに合わせた」と結果の条件に書く（解析フレームの px） */
export const CAMERA_MOVED_PX = 8;

const sig = (x: number, d = 7) => (Number.isFinite(x) ? +x.toPrecision(d) : x);
const roundH = (h: Homography): Homography => h.map((v) => sig(v));

function applyHom(h: Homography, x: number, y: number): [number, number] {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

const SINGLES_CORNERS: [number, number][] = [
  [-COURT.singlesHalfWidth, -COURT.halfLength],
  [COURT.singlesHalfWidth, -COURT.halfLength],
  [COURT.singlesHalfWidth, COURT.halfLength],
  [-COURT.singlesHalfWidth, COURT.halfLength],
];

function roundFit(f: CourtFit): CourtFit {
  const p = (q: { x: number; y: number }) => ({ x: sig(q.x, 6), y: sig(q.y, 6) });
  return {
    ...f,
    H: roundH(f.H),
    Hinv: roundH(f.Hinv),
    corners: { nearLeft: p(f.corners.nearLeft), nearRight: p(f.corners.nearRight), farRight: p(f.corners.farRight), farLeft: p(f.corners.farLeft) },
  };
}

/** エンジンの CameraTrack を保存用に間引く */
export function packCamera(cam: CameraTrack): StoredCamera {
  const starts = (cam.segments ?? []).map((s) => s.start).filter((s) => s > 0);
  const out: number[][] = [];
  let last: { t: number; ok: boolean; pts: [number, number][] } | null = null;
  const n = cam.frames.length;
  cam.frames.forEach((f, i) => {
    const pts = SINGLES_CORNERS.map(([x, y]) => applyHom(f.H, x, y));
    const crossedCut = last != null && starts.some((s) => last!.t < s - 1e-6 && f.t >= s - 1e-6);
    const moved = last != null && pts.some((p, k) => Math.hypot(p[0] - last!.pts[k][0], p[1] - last!.pts[k][1]) >= CAMERA_KEEP_PX);
    if (!last || i === n - 1 || crossedCut || moved || f.ok !== last.ok) {
      out.push([sig(f.t, 6), f.ok ? 1 : 0, ...roundH(f.H)]);
      last = { t: f.t, ok: f.ok, pts };
    }
  });
  return {
    frames: out,
    maxMovePx: cam.maxMovePx,
    lostSec: cam.lostSec,
    ...(cam.segments?.length ? { segments: cam.segments.map((s) => ({ start: sig(s.start, 6), courtH: roundH(s.courtH) })) } : {}),
  };
}

type ViewSource = Pick<RallyCore, 'width' | 'height' | 'court'> & { view?: RallyCore['view'] };
/** エンジンの frameImagePoint・courtCornersAt・cameraAt に渡す形 */
export type EngineView = Pick<RallyEngineResult, 'camera' | 'court' | 'width' | 'height'>;

const viewCache = new WeakMap<object, EngineView | null>();

/** 保存した記録から、エンジンの関数に渡す形を作る（同じ記録なら作り直さない）。コートが無い記録は null */
export function engineView(core: ViewSource): EngineView | null {
  const hit = viewCache.get(core);
  if (hit !== undefined) return hit;
  const v = core.view;
  let out: EngineView | null = null;
  if (v?.fit) {
    const camera: CameraTrack | undefined = v.camera
      ? {
          frames: v.camera.frames.map((r) => ({ t: r[0], ok: r[1] === 1, H: r.slice(2, 11) })),
          maxMovePx: v.camera.maxMovePx,
          lostSec: v.camera.lostSec,
          ...(v.camera.segments?.length ? { segments: v.camera.segments } : {}),
        }
      : undefined;
    out = {
      court: { result: { fit: v.fit }, corners: core.court.corners, excludedRanges: core.court.excludedRanges },
      width: core.width,
      height: core.height,
      ...(camera ? { camera } : {}),
    };
  }
  viewCache.set(core, out);
  return out;
}

/** 時刻 t を含む区間の番号（区間が分かれていなければ 0） */
export function segmentAt(core: ViewSource, t: number): number {
  const sg = core.view?.camera?.segments;
  if (!sg?.length) return 0;
  let k = 0;
  sg.forEach((s, i) => {
    if (s.start <= t + 1e-6) k = i;
  });
  return k;
}

/** 時刻 t のコマのコートを追えていたか（追跡していない記録は true） */
export function cameraOkAt(core: ViewSource, t: number): boolean {
  const fr = core.view?.camera?.frames;
  if (!fr?.length) return true;
  let lo = 0;
  let hi = fr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fr[mid][0] <= t + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  return fr[lo][1] === 1;
}

/** 区間の切り替え（カット）の情報。区間が分かれていなければ null */
export type CutInfo = { count: number; starts: number[] };
export function cutInfo(core: ViewSource): CutInfo | null {
  const sg = core.view?.camera?.segments;
  if (!sg || sg.length < 2) return null;
  const starts = sg.slice(1).map((s) => s.start);
  return { count: starts.length, starts };
}

/** カメラの動きに合わせてコートを追った（手で四隅を指定したときは追わない） */
export function cameraFollowed(core: ViewSource): boolean {
  const c = core.view?.camera;
  return !!c && core.court.source !== 'manual' && c.maxMovePx >= CAMERA_MOVED_PX;
}

/** 球ごとの一覧で、前の行との間に入れる「撮る位置が変わった」の区切り（その行の球の前にカットがあれば、その時刻） */
export function cutBefore(core: ViewSource, prev: Pick<Shot, 't'> | null, s: Pick<Shot, 't'>): number | null {
  const info = cutInfo(core);
  if (!info || !prev) return null;
  return info.starts.find((c) => prev.t < c && s.t >= c) ?? null;
}

export type OverlayTrail = { solid: boolean; pts: [number, number][] };
/** 動画の上に描くもの（どれも再生時刻のコマの正規化座標） */
export type Overlay = {
  trail: OverlayTrail[];
  ball: [number, number] | null;
  /** 今の打球の最初のバウンド：中心と、地面の上の輪（半径 BOUNCE_RING_M）をそのコマに写した点の列 */
  bounce: { c: [number, number]; ring: [number, number][] } | null;
  /** そのコマのコートの線（シングルスの外枠・サービスライン・センター・ネット）。コートが分からなければ空 */
  lines: [number, number][][];
  /** そのコマはコートを追えていない（軌跡・印は出さない） */
  lost: boolean;
  segment: number;
};

export const BOUNCE_RING_M = 0.32;

/** 時刻 t のコマでの、コート座標（m）→ 正規化座標。コートが分からなければ null */
function courtToFrame(core: ViewSource, t: number): ((x: number, y: number) => [number, number]) | null {
  const v = engineView(core);
  const H = v ? cameraAt(v, t) : null;
  if (!H) return null;
  const W = core.width || 1;
  const Hh = core.height || 1;
  return (x, y) => {
    const [px, py] = applyHom(H, x, y);
    return [r4(px / W), r4(py / Hh)];
  };
}

/** 基準の座標（正規化）→ 時刻 t のコマの正規化座標 */
function refToFrame(core: ViewSource, t: number): (p: [number, number]) => [number, number] {
  const v = engineView(core);
  if (!v) return (p) => p;
  const W = core.width || 1;
  const Hh = core.height || 1;
  return ([x, y]) => {
    const q = frameImagePoint(v, t, { x: x * W, y: y * Hh });
    return [r4(q.x / W), r4(q.y / Hh)];
  };
}

/** 時刻 t のコマのシングルスの四隅（正規化座標）。コートが分からなければ記録の四隅 */
export function cornersAt(core: ViewSource, t: number): [number, number][] | null {
  const v = engineView(core);
  return (v ? courtCornersAt(v, t) : null) ?? core.court.corners;
}

/** コートの線（m）：外枠・サービスライン2本・センターサービスライン・ネット */
const COURT_LINES: [number, number][][] = (() => {
  const w = COURT.singlesHalfWidth;
  const L = COURT.halfLength;
  const s = COURT.serviceLineFromNet;
  return [
    [[-w, -L], [w, -L], [w, L], [-w, L], [-w, -L]],
    [[-w, -s], [w, -s]],
    [[-w, s], [w, s]],
    [[0, -s], [0, s]],
    [[-COURT.doublesHalfWidth, 0], [COURT.doublesHalfWidth, 0]],
  ];
})();

/**
 * 再生時刻 t の重ね描き（軌跡・今のボール・最初のバウンドの輪・コートの線）。
 * - 軌跡と今のボールは、保存した「基準の座標」を再生時刻のカメラで写す（frameImagePoint）。
 * - 区間（カット）が分かれているときは、今の区間の点だけを描く（前の区間の点は別の画角なので描かない）。
 *   今の打球が前の区間の球なら、軌跡・ラベル・バウンドの輪は出さない。
 * - そのコマのコートを追えていないときは、軌跡・輪を出さない（位置がずれるため）。
 */
export function overlayAt(core: ViewSource & Pick<RallyCore, 'trail' | 'fps'>, latest: Shot | null, t: number): Overlay {
  const fps = core.fps || 30;
  const frame = Math.round(t * fps);
  const segment = segmentAt(core, t);
  const lost = !cameraOkAt(core, t);
  const toCourt = courtToFrame(core, t);
  const lines = toCourt ? COURT_LINES.map((ln) => ln.map(([x, y]) => toCourt(x, y))) : [];
  if (lost) return { trail: [], ball: null, bounce: null, lines, lost, segment };

  const mine = core.view?.camera?.segments?.length ? core.trail.filter(([f]) => segmentAt(core, f / fps) === segment) : core.trail;
  const toFrame = refToFrame(core, t);
  const sameSeg = latest != null && segmentAt(core, latest.t) === segment;
  const trail = latest && sameSeg ? trailSegments(mine, latest.detail.hitFrame, frame, fps).map((sg) => ({ solid: sg.solid, pts: sg.pts.map(toFrame) })) : [];
  const b = ballAt(mine, frame);
  const ball = b ? toFrame(b) : null;

  let bounce: Overlay['bounce'] = null;
  if (latest && sameSeg && latest.bounceT != null && latest.bounceT <= t + 1e-6) {
    if (latest.bounce && toCourt && core.view) {
      const { x, y } = latest.bounce;
      const ring: [number, number][] = [];
      for (let k = 0; k < 24; k++) {
        const a = (2 * Math.PI * k) / 24;
        ring.push(toCourt(x + BOUNCE_RING_M * Math.cos(a), y + BOUNCE_RING_M * Math.sin(a)));
      }
      bounce = { c: toCourt(x, y), ring };
    } else if (latest.detail.bounceImage) {
      // カメラの記録が無い（前の版の）記録：基準の座標のまま、横長の楕円
      const c: [number, number] = [r4(latest.detail.bounceImage.x / (core.width || 1)), r4(latest.detail.bounceImage.y / (core.height || 1))];
      const ring: [number, number][] = [];
      for (let k = 0; k < 24; k++) {
        const a = (2 * Math.PI * k) / 24;
        ring.push([r4(c[0] + 0.012 * Math.cos(a)), r4(c[1] + 0.006 * Math.sin(a))]);
      }
      bounce = { c, ring };
    }
  }
  return { trail, ball, bounce, lines, lost, segment };
}
