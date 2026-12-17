/**
 * 球ごとの数値（rally-spec.md §4・§6.2 の shots）。
 *
 * - 打った位置：手前の人＝両足首の中点、奥の人＝人の枠の下端の中央を地面に写した点（研究部§4.2）。
 *   ボールの画面位置は地面に写さない（高さがあるので奥で 10m 以上ずれる）。
 * - 最初のバウンド：その打球の後、次の打球の前の最初のバウンド（打ってから config.rally.maxFlightSec 以内）。
 * - 推定の球速：打った位置→最初のバウンドの地上距離 ÷ 時間（平均の速さ。レーダーの初速への換算はしない）。
 *   「—」(null) の条件は研究部§4.4・§9 と CEO 指示（時間の不確かさ 10% 超）、品質チェック第1回の対応
 *   （最初のバウンドが受ける側のコートに落ちた球だけ・打球とバウンドの信頼度）。
 * - ラリーの品質（applyRallyQuality）：同じ側の打球が相手を挟まずに続く割合が上限を超えたラリーは、
 *   何球目・種類・球速・コース・深い球を出さず、着地点だけを参考に残す。
 * - 種類・コース・深い球は自分（手前）の打球だけ。相手はサーブかどうかだけ。
 */
import { byFps, COURT, DEFAULT_RALLY_CONFIG, type RallyConfig } from './config';
import { applyH } from './geometry';
import { bodySize as bodySizeOf, feetImage, LM, mid, point, poseFramesAround, visible, assignSides } from './persons';
import type {
  BallTrack,
  BounceEvent,
  Course,
  CourtFit,
  HitEvent,
  InCourt,
  MissingField,
  MissingReason,
  PersonPose,
  Pt,
  RallyEvent,
  RallyFrame,
  RallySegment,
  Shot,
  ShotStroke,
  SpeedConfidence,
} from './types';

export type MetricsContext = {
  court: CourtFit | null;
  fps: number;
  width: number;
  height: number;
  /** カメラが動いた区間（秒） */
  excludedRanges?: { start: number; end: number }[];
  config?: RallyConfig;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/** 打球をラリーに区切る：打球の間でボールが gapSec 以上見えなければ新しいラリー */
export function segmentRallies(hits: HitEvent[], track: BallTrack, fps: number, gapSec: number): number[] {
  const rallyOf: number[] = [];
  let rally = 1;
  for (let i = 0; i < hits.length; i++) {
    if (i > 0) {
      const a = hits[i - 1].frame;
      const b = hits[i].frame;
      let run = 0;
      let longest = 0;
      for (let f = a + 1; f < b; f++) {
        if (!track.points[f]) run++;
        else run = 0;
        longest = Math.max(longest, run);
      }
      if (longest / fps >= gapSec || hits[i].t - hits[i - 1].t > gapSec * 3) rally++;
    }
    rallyOf.push(rally);
  }
  return rallyOf;
}

/** 打った人の骨格（打球の前後 window の骨格のうち、その側の人） */
function hitterPoses(frames: RallyFrame[], hit: HitEvent, ctx: MetricsContext, windowSec: number): { poses: PersonPose[]; ambiguous: boolean } {
  const out: PersonPose[] = [];
  let unclear = 0;
  let n = 0;
  for (const f of poseFramesAround(frames, hit.t, windowSec)) {
    // ダブルス：その側の人のうち球に近い人（2 人が同じくらいなら決められない）
    const s = assignSides(f.poses, ctx.width, ctx.height, ctx.court, hit.image);
    const p = s[hit.side];
    if (!p) continue;
    n++;
    if (s.ambiguous?.[hit.side]) unclear++;
    out.push(p);
  }
  // 打った人が決められない（半分以上のコマで同じ側の 2 人のどちらか分からない）：骨格を使わない（種類・打った位置を出さない）
  if (n && unclear * 2 >= n) return { poses: [], ambiguous: true };
  if (!out.length && hit.pose) out.push(hit.pose);
  return { poses: out, ambiguous: false };
}

/**
 * 打つ前に球が遠くから飛んできたか（サーブではない：スマッシュ・ボレーなど）。打つ前 config.shotType.tossWindowSec の
 * 見えた点のうち、打点から画面の横方向に打った人の体の大きさ × tossMaxSpreadBody より離れた点があれば true。
 * サーブのトスは打つ人の頭の上でほぼ縦に動くだけ。
 */
function incomingBall(track: BallTrack, hit: HitEvent, poses: PersonPose[], ctx: MetricsContext): boolean {
  const config = ctx.config ?? DEFAULT_RALLY_CONFIG;
  const pose = hit.pose ?? poses[0];
  let size = pose ? bodySizeOf(pose, ctx.width, ctx.height) : null;
  if (!size) size = ctx.height * 0.1;
  const lim = size * config.shotType.tossMaxSpreadBody;
  const t0 = hit.t - config.shotType.tossWindowSec;
  for (let f = Math.max(0, hit.frame - Math.ceil(config.shotType.tossWindowSec * ctx.fps)); f < hit.frame - 1; f++) {
    const p = track.points[f];
    if (!p || p.interpolated || p.t < t0) continue;
    if (Math.abs(p.x - hit.image.x) > lim) return true;
  }
  return false;
}

/** 打った位置（m）と不確かさ */
function hitPosition(poses: PersonPose[], hit: HitEvent, ctx: MetricsContext): { pos: Pt; sigma: number } | null {
  if (!ctx.court || !poses.length) return null;
  const cfg = (ctx.config ?? DEFAULT_RALLY_CONFIG).speed;
  // 打球に一番近い骨格（hit.pose があればそれ）
  const pose = hit.pose ?? poses[Math.floor(poses.length / 2)];
  const f = feetImage(pose, ctx.width, ctx.height, hit.side === 'far');
  if (!f) return null;
  const pos = applyH(ctx.court.Hinv, f);
  let sigma = hit.side === 'near' ? cfg.hitPosSigmaNearM : cfg.hitPosSigmaFarM;
  // 手前の人でも足首が見えず枠の下端を使ったときは奥と同じ扱い
  const ankles = visible(pose, LM.lAnkle) && visible(pose, LM.rAnkle);
  if (hit.side === 'near' && !ankles) sigma = cfg.hitPosSigmaFarM;
  // 足元の 1px が地面で何 m か（低い位置のカメラでは奥の 1px が 0.5m を超える）× 足元の位置の不確かさ（px、640 幅）
  const k = ctx.width / 640;
  const ax = applyH(ctx.court.Hinv, { x: f.x + k, y: f.y });
  const ay = applyH(ctx.court.Hinv, { x: f.x, y: f.y + k });
  const mPer640Px = Math.max(Math.hypot(ax.x - pos.x, ax.y - pos.y), Math.hypot(ay.x - pos.x, ay.y - pos.y));
  sigma = Math.max(sigma, mPer640Px * (ankles && hit.side === 'near' ? cfg.hitFootSigmaPx : cfg.hitBoxSigmaPx));
  return { pos, sigma: Math.round(sigma * 1000) / 1000 };
}

/** 種類の判定（自分の打球）。決められなければ null と信頼度 */
function classifyStroke(
  poses: PersonPose[],
  hit: HitEvent,
  ctx: MetricsContext,
  isFirstInRally: boolean,
  hitPos: Pt | null,
  incoming = false,
): { type: ShotStroke | null; confidence: number | null } {
  const config = ctx.config ?? DEFAULT_RALLY_CONFIG;
  const { width: W, height: H } = ctx;
  const nearBaseline = hitPos ? Math.abs(hitPos.y) >= COURT.halfLength - config.shotType.serveBaselineWithinM : false;
  // サーブはラリーの最初に、ベースライン付近から、トスした球を打つ。遠くから来た球を頭の上で打つのはスマッシュ（種類の候補にないので出さない）
  const serveOk = isFirstInRally && nearBaseline && !incoming;
  if (!poses.length) {
    // 骨格がなくても、ラリーの最初にベースライン付近からトスした球を打ったらサーブ
    if (serveOk) return { type: 'serve', confidence: 0.5 };
    return { type: null, confidence: null };
  }
  const domW = config.hand === 'right' ? LM.rWrist : LM.lWrist;
  const offW = config.hand === 'right' ? LM.lWrist : LM.rWrist;
  let votesServe = 0;
  let votesFore = 0;
  let votesBack = 0;
  let votesTwo = 0;
  let usable = 0;
  for (const pose of poses) {
    const limbs = [LM.lShoulder, LM.rShoulder, LM.lElbow, LM.rElbow, LM.lWrist, LM.rWrist];
    const conf = limbs.reduce((s, i) => s + (pose[i]?.visibility ?? 0), 0) / limbs.length;
    if (conf < config.shotType.minUpperLimbConfidence || !visible(pose, domW)) continue;
    usable++;
    const wrist = point(pose, domW, W, H)!;
    const nose = point(pose, LM.nose, W, H);
    const sh = mid(pose, LM.lShoulder, LM.rShoulder, W, H);
    if (!sh) continue;
    if (nose && wrist.y < nose.y) votesServe++;
    // 手前の人は奥を向いているので、画面の右＝体の右。利き手側（右利きなら右）ならフォア
    const contactX = hit.image.x;
    const sideSign = Math.sign((contactX + wrist.x) / 2 - sh.x);
    const domSign = config.hand === 'right' ? 1 : -1;
    if (sideSign === domSign) votesFore++;
    else votesBack++;
    const off = point(pose, offW, W, H);
    const ls = point(pose, LM.lShoulder, W, H);
    const rs = point(pose, LM.rShoulder, W, H);
    if (off && ls && rs) {
      const shoulderW = Math.max(Math.hypot(ls.x - rs.x, ls.y - rs.y), 1);
      if (Math.hypot(off.x - wrist.x, off.y - wrist.y) / shoulderW < config.shotType.twoHandedWristRatio) votesTwo++;
    }
  }
  if (!usable) return { type: serveOk ? 'serve' : null, confidence: serveOk ? 0.5 : null };
  if (votesServe * 2 > usable) {
    // 手首が頭より上：サーブの条件を満たさなければスマッシュ・ハイボレー（候補にないので出さない）
    return serveOk ? { type: 'serve', confidence: r2(votesServe / usable) } : { type: null, confidence: null };
  }
  if (serveOk && votesServe > 0) return { type: 'serve', confidence: 0.6 };
  if (votesFore === votesBack) return { type: null, confidence: 0.5 };
  if (votesFore > votesBack) return { type: 'forehand', confidence: r2(votesFore / usable) };
  const two = votesTwo * 2 > usable;
  return { type: two ? 'backhand_two' : 'backhand_one', confidence: r2((votesBack / usable) * (two ? votesTwo / usable : 1 - votesTwo / usable)) };
}

/** 相手コートの中か（サーブはサービスボックス）。ラインの内外 nearLineM は near_line */
export function inCourtOf(bounce: Pt, by: 'self' | 'opponent', isServe: boolean, hitPos: Pt | null, config: RallyConfig, sigmaM = 0): InCourt {
  const targetSign = by === 'self' ? 1 : -1;
  if (Math.sign(bounce.y) !== targetSign) return 'net';
  const y = Math.abs(bounce.y);
  let xMin: number = -COURT.singlesHalfWidth;
  let xMax: number = COURT.singlesHalfWidth;
  let yMax: number = COURT.halfLength;
  if (isServe) {
    yMax = COURT.serviceLineFromNet;
    // 対角のサービスボックス：サーバーの x と反対側
    const sx = hitPos ? hitPos.x : 0;
    if (sx >= 0) xMax = 0;
    else xMin = 0;
  }
  // 境界までの符号つき距離（内側が正）
  const d = Math.min(bounce.x - xMin, xMax - bounce.x, yMax - y);
  // 着地点の不確かさが大きい（奥のコートが潰れて写る低い位置のカメラなど）ときは、ライン際の幅をその 2 倍まで広げる
  if (Math.abs(d) <= Math.max(config.depth.nearLineM, 2 * sigmaM)) return 'near_line';
  return d > 0 ? 'in' : 'out';
}

export function courseOf(bounce: Pt, hitPos: Pt, config: RallyConfig): { course: Course | null; reason?: MissingReason } {
  if (Math.abs(bounce.x) < config.course.centreBandHalfWidthM) return { course: 'center' };
  if (Math.abs(hitPos.x) < config.course.centreHitHalfWidthM) return { course: null, reason: 'center_hit' };
  return { course: Math.sign(bounce.x) === Math.sign(hitPos.x) ? 'straight' : 'cross' };
}

function inRanges(t: number, ranges: { start: number; end: number }[] | undefined): boolean {
  return !!ranges && ranges.some((r) => t >= r.start && t <= r.end);
}

/** 打球・バウンドから球ごとの数値を出す */
export function computeShots(events: RallyEvent[], track: BallTrack, frames: RallyFrame[], ctx: MetricsContext): { shots: Shot[]; rallies: RallySegment[] } {
  const config = ctx.config ?? DEFAULT_RALLY_CONFIG;
  const sp = config.speed;
  const hits = events.filter((e): e is HitEvent => e.kind === 'hit');
  const bounces = events.filter((e): e is BounceEvent => e.kind === 'bounce');
  const rallyOf = segmentRallies(hits, track, ctx.fps, config.rally.gapSec);
  const windowSec = config.shotType.impactWindowFrames / 30;
  const shots: Shot[] = [];
  let playerShotNo = 0;
  let order = 0;
  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    const next = hits[i + 1];
    const rally = rallyOf[i];
    const firstInRally = i === 0 || rallyOf[i - 1] !== rally;
    order = firstInRally ? 1 : order + 1;
    const by = hit.side === 'near' ? 'self' : 'opponent';
    if (by === 'self') playerShotNo++;
    const missing: { field: MissingField; reason: MissingReason }[] = [];
    const miss = (field: MissingField, reason: MissingReason) => {
      if (!missing.some((m) => m.field === field)) missing.push({ field, reason });
    };

    const hitter = hitterPoses(frames, hit, ctx, windowSec);
    const poses = hitter.poses;
    // 打った人が決められない（ダブルスで同じ側の 2 人のどちらか分からない）ときは、打った位置も出さない
    const hp = hitter.ambiguous ? null : hitPosition(poses, hit, ctx);
    const hitPos = hp ? { x: r2(hp.pos.x), y: r2(hp.pos.y) } : null;

    // 種類
    let type: ShotStroke | null = null;
    let typeConfidence: number | null = null;
    if (by === 'self') {
      const c = hitter.ambiguous ? { type: null, confidence: null } : classifyStroke(poses, hit, ctx, firstInRally, hp?.pos ?? null, incomingBall(track, hit, poses, ctx));
      type = c.type;
      typeConfidence = c.confidence;
      if (!type) miss('type', 'type_unclear');
    } else if (firstInRally && hp && Math.abs(hp.pos.y) >= COURT.halfLength - config.shotType.serveBaselineWithinM && !incomingBall(track, hit, poses, ctx)) {
      type = 'serve';
      typeConfidence = 0.6;
    }
    const isServe = type === 'serve';
    const prevShot = shots[shots.length - 1];
    const isReturn = by === 'self' && !firstInRally && !!prevShot && prevShot.rally === rally && prevShot.by === 'opponent' && prevShot.type === 'serve';

    // 最初のバウンド（次の打球の前）
    // 飛行時間の上限を超えたバウンドは、別の球のバウンドとみなして結び付けない（品質チェック RA-1）
    const endT = Math.min(next ? next.t : Infinity, hit.t + config.rally.maxFlightSec);
    const bounce = bounces.find((b) => b.t > hit.t && b.t <= endT) ?? null;
    const bounceT = bounce ? r2(bounce.t) : null;
    const flightSec = bounce ? r2(bounce.t - hit.t) : null;
    // 着地点を出すのは、カメラを追えていて、位置が確か（不確かさ・信頼度）なバウンドだけ。
    // 品質の低いラリーでも「参考：着地点」として出るので、ここで止める（実動画 IMG_4366：追えていない区間・不確かさ 4.8m の点が出ていた）
    let landingReason: MissingReason | null = null;
    if (bounce?.court) {
      if (inRanges(bounce.t, ctx.excludedRanges)) landingReason = 'camera_moved';
      else if ((bounce.sigmaM ?? 0) > config.depth.maxLandingSigmaM || bounce.confidence < sp.minBounceConfidence) landingReason = 'low_confidence';
    }
    const bouncePos = bounce?.court && !landingReason ? { x: r2(bounce.court.x), y: r2(bounce.court.y) } : null;
    let bounceReason: MissingReason = 'bounce_not_seen';
    if (landingReason) {
      miss('bounce', landingReason);
      bounceReason = landingReason;
    } else if (!bounce) {
      // 次の打球まで見えていたのにバウンドがない＝ボレー
      if (next) {
        let seen = 0;
        for (let f = hit.frame; f <= next.frame; f++) if (track.points[f]) seen++;
        if (seen >= (next.frame - hit.frame) * 0.8) bounceReason = 'volley';
      }
      miss('bounce', bounceReason);
    } else if (!ctx.court) miss('bounce', 'no_court');

    // 見えた点の数
    let tracked = 0;
    const lastF = bounce ? bounce.frame : hit.frame;
    for (let f = hit.frame; f <= lastF; f++) {
      const p = track.points[f];
      if (p && !p.interpolated) tracked++;
    }
    const expected = bounce ? Math.max(1, Math.round((bounce.t - hit.t) * ctx.fps)) : 0;

    // 球速
    let speedKmh: number | null = null;
    let speedConfidence: SpeedConfidence | null = null;
    let rawSpeed: number | null = null;
    let distanceM: number | null = null;
    let relError: number | null = null;
    let flightSigma: number | null = null;
    const moved = inRanges(hit.t, ctx.excludedRanges) || (bounce ? inRanges(bounce.t, ctx.excludedRanges) : false);
    if (!ctx.court) miss('speedKmh', 'no_court');
    else if (moved) miss('speedKmh', 'camera_moved');
    else if (!bounce || !bouncePos) miss('speedKmh', bounceReason);
    else if (by === 'self' ? bounce.court!.y <= 0 : bounce.court!.y >= 0) {
      // 受ける側のコートに落ちていない：バウンドと打球の取り違えが疑われる（品質チェック RA-1）
      miss('speedKmh', 'net');
    } else if (!hp) miss('speedKmh', 'hit_unclear');
    else if (hit.confidence < sp.minHitConfidence || bounce.confidence < sp.minBounceConfidence) miss('speedKmh', 'low_confidence');
    else {
      const flight = bounce.t - hit.t;
      distanceM = Math.hypot(bounce.court!.x - hp.pos.x, bounce.court!.y - hp.pos.y);
      rawSpeed = (distanceM / flight) * 3.6;
      flightSigma = Math.hypot(hit.tSigma, bounce.tSigma);
      const bSig = bounce.sigmaM ?? 0;
      const dSig = Math.hypot(hp.sigma, bSig);
      const timeRel = flightSigma / flight;
      relError = Math.hypot(dSig / Math.max(distanceM, 0.1), timeRel);
      const range = isServe ? sp.plausibleKmh.serve : type ? sp.plausibleKmh.groundstroke : sp.plausibleKmh.unknown;
      if (tracked < byFps(sp.minTrackedPoints, ctx.fps) || tracked < expected * sp.minTrackedFraction) miss('speedKmh', 'few_track_points');
      else if (bounce.residualPx > sp.maxFitResidualRmsPx || bSig > sp.maxBounceSigmaM) miss('speedKmh', 'low_confidence');
      else if (hp.sigma > sp.maxHitPosSigmaM) miss('speedKmh', 'hit_unclear');
      else if (timeRel > sp.maxTimeRelError) miss('speedKmh', 'flight_too_short');
      else if (relError > sp.maxRelativeError) miss('speedKmh', 'low_confidence');
      else if (distanceM < sp.distanceRangeM[0] || distanceM > sp.distanceRangeM[1] || rawSpeed < range[0] || rawSpeed > range[1])
        miss('speedKmh', 'out_of_range');
      else {
        speedKmh = Math.round(rawSpeed);
        speedConfidence = relError <= sp.highConfidenceRelError ? 'high' : 'medium';
      }
    }

    // 着地・コース・深い球
    const bounceSigma = bounce?.sigmaM ?? 0;
    const inCourt = bouncePos ? inCourtOf(bouncePos, by, isServe, hitPos, config, bounceSigma) : null;
    let course: Course | null = null;
    let deep: boolean | null = null;
    if (by === 'self' && !isServe) {
      if (!bouncePos) {
        miss('course', bounceReason === 'volley' ? 'volley' : ctx.court ? bounceReason : 'no_court');
        miss('deep', bounceReason === 'volley' ? 'volley' : ctx.court ? bounceReason : 'no_court');
      } else if (inCourt === 'net' || inCourt === 'out') {
        // 相手コートに届いていない／明らかに外：コース・深い球の分母に入れない
        miss('course', 'out_of_range');
        miss('deep', 'out_of_range');
      } else if (bounceSigma > config.depth.maxBounceSigmaM) {
        // 着地点が確かでない（奥のコートが潰れて写る・球が小さい）：深い球・コースを出さない（実動画 IMG_4366/4367）
        miss('course', 'low_confidence');
        miss('deep', 'low_confidence');
      } else {
        if (!hitPos) miss('course', 'hit_unclear');
        else {
          const c = courseOf(bouncePos, hitPos, config);
          course = c.course;
          if (c.reason) miss('course', c.reason);
        }
        const fromBaseline = COURT.halfLength - Math.abs(bouncePos.y);
        deep = fromBaseline <= config.depth.deepWithinFromBaselineM && fromBaseline >= -config.depth.includeBeyondBaselineM;
      }
    }

    shots.push({
      seq: i + 1,
      rally,
      orderInRally: order,
      by,
      playerShotNo: by === 'self' ? playerShotNo : null,
      t: r2(hit.t),
      bounceT,
      flightSec,
      type,
      isReturn,
      hitPos,
      bounce: bouncePos,
      speedKmh,
      speedConfidence,
      course,
      deep,
      inCourt,
      missing,
      detail: {
        side: hit.side,
        hitFrame: hit.frame,
        hitImage: hit.image,
        bounceImage: bounce ? bounce.image : null,
        distanceM: distanceM == null ? null : r2(distanceM),
        hitSigmaM: hp ? hp.sigma : null,
        bounceSigmaM: bounce?.sigmaM ?? null,
        flightSigmaSec: flightSigma == null ? null : Math.round(flightSigma * 10000) / 10000,
        relError: relError == null ? null : Math.round(relError * 1000) / 1000,
        trackedPoints: tracked,
        expectedPoints: expected,
        hitConfidence: hit.confidence,
        bounceConfidence: bounce ? bounce.confidence : null,
        typeConfidence,
        rawSpeedKmh: rawSpeed == null ? null : Math.round(rawSpeed * 10) / 10,
      },
    });
  }
  // ラリーの区間
  const rallies: RallySegment[] = [];
  for (const s of shots) {
    const last = rallies[rallies.length - 1];
    const end = s.bounceT ?? s.t;
    if (!last || last.index !== s.rally) rallies.push({ index: s.rally, start: s.t, end, shotCount: 1 });
    else {
      last.end = Math.max(last.end, end);
      last.shotCount++;
    }
  }
  return { shots, rallies };
}

/** 同じラリーの中で、同じ側の打球が相手の打球を挟まずに続いた組の数と、隣り合う打球の組の数 */
export function sameSidePairs(shots: Pick<Shot, 'rally' | 'by'>[], rally: number): { same: number; pairs: number } {
  const list = shots.filter((s) => s.rally === rally);
  let same = 0;
  for (let i = 1; i < list.length; i++) if (list[i].by === list[i - 1].by) same++;
  return { same, pairs: Math.max(0, list.length - 1) };
}

/**
 * ラリーごとの品質（品質チェック RA-2・CEO 決定 2026-12-17）。shots・rallies は時刻順で、rally の番号が付いていること。
 * - 同じ側が続く割合（sameSidePairs）が config.quality.maxSameSideRatio 以上のラリーと、打球が1つ以下のラリーは 'low'：
 *   球に lowQuality を付け、何球目・種類・リターン・球速・コース・深い球を出さない（着地点だけ残す）。
 * - 'ok' のラリーでも、同じ側が続いた後ろの打球は「打球かどうか確かでない」として、種類・球速・コース・深い球を出さない。
 * - 何球目（playerShotNo）は 'ok' のラリーの自分の打球だけで数え直す。
 * 新しい配列を返す（入力は変えない）。
 */
export function applyRallyQuality(shots: Shot[], rallies: RallySegment[], config: RallyConfig = DEFAULT_RALLY_CONFIG): { shots: Shot[]; rallies: RallySegment[] } {
  const quality = new Map<number, { quality: 'ok' | 'low'; ratio: number }>();
  for (const r of rallies) {
    const { same, pairs } = sameSidePairs(shots, r.index);
    const ratio = pairs ? same / pairs : 0;
    // CEO決定：ちょうど閾値も低品質。打球が1つ以下（pairs=0）のラリーも試験中は確かめられないので低品質
    quality.set(r.index, { quality: pairs === 0 || ratio >= config.quality.maxSameSideRatio ? 'low' : 'ok', ratio: Math.round(ratio * 1000) / 1000 });
  }
  const strip = (s: Shot, reason: MissingReason, keepNo: boolean): Shot => {
    const missing = s.missing.filter((m) => m.field !== 'speedKmh' && m.field !== 'type' && m.field !== 'course' && m.field !== 'deep');
    missing.push({ field: 'speedKmh', reason });
    if (s.by === 'self') {
      missing.push({ field: 'type', reason });
      if (s.type !== 'serve' || reason === 'rally_unreliable') missing.push({ field: 'course', reason }, { field: 'deep', reason });
    }
    return {
      ...s,
      playerShotNo: keepNo ? s.playerShotNo : null,
      type: null,
      isReturn: false,
      speedKmh: null,
      speedConfidence: null,
      course: null,
      deep: null,
      missing,
    };
  };
  let no = 0;
  const out: Shot[] = [];
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const q = quality.get(s.rally)?.quality ?? 'ok';
    if (q === 'low') {
      const low: Shot = { ...strip(s, 'rally_unreliable', false), lowQuality: true };
      // 参考の着地点は、受ける側のコートに落ちた球だけ。打った人の側の「バウンド」は打球・ボールつきの見間違いが多い
      // （実動画 IMG_4366/4367：手前の選手の近くの折れが自陣の着地点として出ていた）
      // 打球の信頼度が低い球（球速の条件と同じ下限）の着地点も出さない（実動画 IMG_4366：スマッシュの後の見間違いの「打球」）
      if (low.bounce && (low.detail.hitConfidence < config.speed.minHitConfidence || (low.by === 'self' ? low.bounce.y <= 0 : low.bounce.y >= 0))) {
        low.bounce = null;
        low.inCourt = null;
        low.missing = [...low.missing.filter((m) => m.field !== 'bounce' && m.field !== 'inCourt'), { field: 'bounce', reason: 'net' }];
      }
      out.push(low);
      continue;
    }
    const prev = shots[i - 1];
    const renumbered: Shot = { ...s, playerShotNo: s.by === 'self' ? ++no : null };
    if (prev && prev.rally === s.rally && prev.by === s.by) out.push(strip(renumbered, 'hit_unclear', true));
    else out.push(renumbered);
  }
  return {
    shots: out,
    rallies: rallies.map((r) => ({ ...r, quality: quality.get(r.index)!.quality, sameSideRatio: quality.get(r.index)!.ratio })),
  };
}
