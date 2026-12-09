/**
 * 画面の表示ロジック（純粋な関数）のテスト。結果は合成データを解析エンジンに通したものを使う。
 */
import { describe, expect, it } from 'vitest';

import { defaultRules } from '../../analysis/defaultRules';
import { analyzeSwing } from '../../analysis/engine';
import type { AnalysisResult, RuleJudgement } from '../../analysis/types';
import { idealServe, stiffKneeServe } from '../../analysis/__tests__/fixtures/synth';
import type { ShareListItem } from '../../api/types';
import { unknownReasonText } from '../../copy/ja';
import { missing } from '../../copy/missing';
import type { AnalysisMeta, AnalysisRecord } from '../../storage/types';
import { chainChartModel, MIN_CHAIN_FPS, ratioLabel, speedRows } from '../chain';
import { compareCandidates, compareRows, comparable, defaultPair, expiredForCoach, hasLowConfidence } from '../compare';
import { angleDeg, makeDrawing, shapeToStrokes, splitByColor } from '../drawing';
import { formatClock, formatSec } from '../format';
import { filterInbox, memberOptions, splitHandled, tabCounts } from '../inbox';
import { attentionMarkers, clusterMarkers, neighborMarker } from '../markers';
import {
  confidenceTier,
  countLevels,
  displayLevel,
  effectiveLevel,
  isPendingVerification,
  judgementText,
  metaCounts,
  showAllClear,
  displayOf,
  guideText,
  isJuniorSubject,
  juniorNoteFor,
  meterModel,
  priorityItems,
  unknownText,
  valueText,
} from '../present';
import { base64Bytes, buildShareRequest, looksLikeJpeg, MAX_STILL_BYTES, resultShape, ShareValidationError, stillCandidates } from '../share';
import { frameAtTime, roundTrack, skeletonEdges, thinTrack } from '../track';
import { defaultTrim, moveTrim, retakeReasons, TRIM_MAX_SEC, TRIM_MIN_SEC, trimValid } from '../trim';

const SIDE = { stroke: 'serve', hand: 'right', view: 'side' } as const;
const BACK_SERVE = { stroke: 'serve', hand: 'right', view: 'back' } as const;
const track = idealServe();
const result = analyzeSwing(track, SIDE, defaultRules);
const stiff = analyzeSwing(stiffKneeServe(), SIDE, defaultRules);

const j = (over: Partial<RuleJudgement>): RuleJudgement => ({
  ruleId: 'serve_low_knee_flexion',
  category: 'injury',
  bodyRegion: 'shoulder',
  metric: 'front_knee_flexion_max',
  level: 'ok',
  value: 30,
  direction: 'below',
  caution: 25,
  alert: 15,
  confidence: 0.9,
  minConfidence: 0.6,
  evidence: [],
  literatureFinding: '',
  appThresholdRationale: '',
  coachingCue: '',
  ...over,
});

const withConfidence = (r: AnalysisResult, level: 'high' | 'medium' | 'low', suppressed = false): AnalysisResult => ({
  ...r,
  confidence: { ...r.confidence, level, suppressed },
});

const meta = (id: string, over: Partial<AnalysisMeta> = {}): AnalysisMeta => ({
  id,
  createdAt: `2026-12-0${id}T10:00:00.000Z`,
  recordedAt: `2026-12-0${id}T10:00:00.000Z`,
  subject: { kind: 'self' },
  device: 'member',
  conditions: SIDE,
  counts: { alert: 0, caution: 0, ok: 0, unknown: 0 },
  confidenceLevel: 'high',
  shares: [],
  ...over,
});

const record = (over: Partial<AnalysisRecord> = {}): AnalysisRecord => ({
  ...meta('1'),
  trim: { start: 0, end: 2 },
  videoUri: 'file:///clip.mp4',
  autoImpactFrame: result.phases.impactFrame,
  result,
  track: roundTrack(track),
  ...over,
});

describe('S07 表示：信頼度・件数・優先3点', () => {
  it('信頼度「低」では要確認・注意を「参考」に弱める', () => {
    expect(displayLevel(j({ level: 'alert' }), 'low')).toBe('reference');
    expect(displayLevel(j({ level: 'caution' }), 'low')).toBe('reference');
    expect(displayLevel(j({ level: 'ok' }), 'low')).toBe('ok');
    expect(displayLevel(j({ level: 'alert' }), 'high')).toBe('alert');
    const c = countLevels([j({ level: 'alert' }), j({ level: 'caution' }), j({ level: 'unknown' })], 'low');
    expect(c).toMatchObject({ alert: 0, caution: 0, reference: 2, unknown: 1 });
  });

  it('判定を出さなかった結果は tier=none、優先点も出さない', () => {
    const r = withConfidence(stiff, 'low', true);
    expect(confidenceTier(r)).toBe('none');
    expect(priorityItems(r)).toEqual([]);
    expect(priorityItems(withConfidence(stiff, 'low'))).toEqual([]);
  });

  it('優先点は最大3つ、要確認が先、同じ指標は1つにまとめる', () => {
    const r = withConfidence(stiff, 'high');
    const items = priorityItems(r);
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(3);
    const metrics = items.map((x) => x.metric);
    expect(new Set(metrics).size).toBe(metrics.length);
    const firstCaution = items.findIndex((x) => x.level === 'caution');
    if (firstCaution >= 0) expect(items.slice(firstCaution).every((x) => x.level !== 'alert')).toBe(true);
  });

  it('値と目安の文は単位つきで整える', () => {
    expect(valueText('front_knee_flexion_max', 23.46)).toMatch(/23°/);
    expect(valueText('front_knee_flexion_max', null)).toBe('—');
    expect(guideText(j({}))).toContain('25');
    const m = meterModel(j({ value: 20 }));
    expect(m.min).toBeLessThan(15);
    expect(m.max).toBeGreaterThan(25);
  });

  it('提案指標の表示は missing.ts の仮置きで単位が付く', () => {
    expect(displayOf('trunk_extension_world_max')?.unit).toBe('°');
    expect(valueText('trunk_extension_world_max', 21.2)).toBe('21°');
  });
});

describe('測れない理由・ジュニア', () => {
  it('撮影方向が違うときは、測れる方向と今の方向を差し込む', () => {
    const t = unknownText({ ruleId: 'serve_elbow_drop_at_trophy', reason: 'view_not_supported' }, { view: 'side' }, defaultRules);
    expect(t).not.toContain('{');
    expect(t.length).toBeGreaterThan(5);
  });

  it('判定停止中（suspended）のルールは停止中の文、それ以外の not_implemented は ja.ts の文', () => {
    const suspended = defaultRules.rules.find((r) => r.suspended);
    if (suspended) expect(unknownText({ ruleId: suspended.id, reason: 'not_implemented' }, { view: 'side' }, defaultRules)).toBe(missing.suspended);
    expect(unknownText({ ruleId: 'serve_low_knee_flexion', reason: 'not_implemented' }, { view: 'side' }, defaultRules)).toBe(
      unknownReasonText.not_implemented,
    );
  });

  it('理由が無い・未知のコードでも文が出る', () => {
    expect(unknownText({ ruleId: 'x' }, { view: 'side' }, defaultRules)).toBe(unknownReasonText.missing_landmarks);
  });

  it('ジュニアの腰のルールは juniorNote を必ず返す（大人には出さない）', () => {
    const lowerBack = defaultRules.rules.filter((r) => r.bodyRegion === 'lower_back');
    expect(lowerBack.length).toBeGreaterThan(0);
    for (const r of lowerBack) {
      expect(juniorNoteFor(r.id, true)).toBeTruthy();
      expect(juniorNoteFor(r.id, false)).toBeNull();
    }
  });

  it('ジュニアかどうか：子ども・会員未選択・ログインなしは出す側に倒す', () => {
    expect(isJuniorSubject({ kind: 'child', memberId: 'c', name: 'A' }, 'member')).toBe(true);
    expect(isJuniorSubject({ kind: 'member', memberId: 'm', name: 'B', junior: false }, 'staff')).toBe(false);
    expect(isJuniorSubject({ kind: 'member', memberId: 'm', name: 'B' }, 'staff')).toBe(true);
    expect(isJuniorSubject({ kind: 'none' }, 'staff')).toBe(true);
    expect(isJuniorSubject({ kind: 'self' }, 'member')).toBe(false);
    expect(isJuniorSubject({ kind: 'self' }, 'guest')).toBe(true);
  });
});

describe('S09 運動連鎖の図', () => {
  it('60fps の理想のサーブ：5段そろい、順番どおり（入れ替わりなし）', () => {
    const m = chainChartModel(result, track)!;
    expect(m).not.toBeNull();
    expect(m.rows).toHaveLength(5);
    expect(m.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(m.swaps).toEqual([]);
    expect(m.xMin).toBeLessThan(0);
    expect(m.xMax).toBeGreaterThan(0);
  });

  it(`${MIN_CHAIN_FPS}fps 未満では図を出さない`, () => {
    const r30 = { ...result, confidence: { ...result.confidence, fps: 30 } };
    expect(chainChartModel(r30, track)).toBeNull();
  });

  it('速さの受け渡しは4組、比は小数1桁', () => {
    const rows = speedRows(result);
    expect(rows).toHaveLength(4);
    expect(rows[0].from).toBe('pelvis');
    expect(rows[3].to).toBe('hand');
    expect(ratioLabel(1.444)).toBe('1.4');
    for (const r of rows) if (r.ratio != null) expect(r.width).toBeGreaterThanOrEqual(2);
  });
});

describe('S10 骨格・マーカー', () => {
  it('利き腕は右なら 12-14-16、左なら 11-13-15', () => {
    expect(skeletonEdges('right').leadArm).toEqual([
      [12, 14],
      [14, 16],
    ]);
    expect(skeletonEdges('left').leadArm).toEqual([
      [11, 13],
      [13, 15],
    ]);
  });

  it('時刻 → いちばん近いコマ', () => {
    expect(frameAtTime(track, 0)).toBe(0);
    expect(frameAtTime(track, 1 / 60 + 0.001)).toBe(1);
    expect(frameAtTime(track, 999)).toBe(track.frames.length - 1);
  });

  it('マーカーは 24px より近いと1つにまとめ、要確認を優先', () => {
    const ms = [
      { frame: 10, t: 0.1, level: 'caution' as const, ruleIds: ['a'] },
      { frame: 12, t: 0.12, level: 'alert' as const, ruleIds: ['b'] },
      { frame: 80, t: 0.8, level: 'caution' as const, ruleIds: ['c'] },
    ];
    const c = clusterMarkers(ms, (f) => f * 2);
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ count: 2, level: 'alert' });
    expect(neighborMarker(ms, 12, 1)).toBe(80);
    expect(neighborMarker(ms, 12, -1)).toBe(10);
    expect(neighborMarker(ms, 80, 1)).toBeNull();
  });

  it('注目場面は注意・要確認のコマだけ', () => {
    for (const m of attentionMarkers(stiff)) expect(['alert', 'caution']).toContain(m.level);
  });
});

describe('S04 切り出し・S06 撮り直し', () => {
  it('切り出しは 0.5〜4 秒に収める', () => {
    expect(defaultTrim(10)).toEqual({ start: 0, end: 3 });
    const a = moveTrim({ start: 0, end: 3 }, 'end', 9, 10);
    expect(a.end - a.start).toBeCloseTo(TRIM_MAX_SEC);
    const b = moveTrim({ start: 2, end: 3 }, 'start', 2.9, 10);
    expect(b.end - b.start).toBeGreaterThanOrEqual(TRIM_MIN_SEC - 1e-9);
    expect(trimValid(a, 10)).toBe(true);
    expect(trimValid({ start: 0, end: 0.2 }, 10)).toBe(false);
  });

  it('撮り直しの案内は理由に応じて選ぶ', () => {
    expect(retakeReasons({ errorCode: 'no_person' })).toContain('noPerson');
    const r = { confidence: { ...result.confidence, notes: ['low_fps' as const, 'low_visibility' as const] } };
    expect(retakeReasons({ result: r })).toEqual(expect.arrayContaining(['lowFps', 'dark']));
  });
});

describe('S12 比較', () => {
  it('比べられるのは同じ人・ストローク・撮影方向', () => {
    const a = meta('1');
    const b = meta('2');
    const c = meta('3', { conditions: { ...SIDE, view: 'back' } });
    const d = meta('4', { subject: { kind: 'child', memberId: 'k', name: 'K' } });
    expect(comparable(a, b)).toBe(true);
    expect(comparable(a, c)).toBe(false);
    expect(comparable(a, d)).toBe(false);
    const cand = compareCandidates(b, [a, b, c, d]);
    expect(cand.map((x) => x.meta.id)).toEqual(['3', '2', '1']);
    expect(cand.find((x) => x.meta.id === '3')?.selectable).toBe(false);
    expect(defaultPair(b, [a, b, c, d])?.map((m) => m.id)).toEqual(['1', '2']);
    expect(defaultPair(c, [a, b, c])).toBeNull();
  });

  it('判定が軽くなれば better、重くなれば worse', () => {
    const rows = compareRows(withConfidence(stiff, 'high'), withConfidence(result, 'high'));
    const knee = rows.find((r) => r.ruleId === 'serve_low_knee_flexion');
    expect(knee?.previous?.level).not.toBe('ok');
    expect(knee?.change).toBe('better');
    expect(knee?.arrow).toBe('up');
    expect(hasLowConfidence(withConfidence(result, 'low'), result)).toBe(true);
  });

  it('コーチの端末の会員の解析は30日で期限切れ（自分のものは消さない）', () => {
    const old = meta('1', { device: 'coach', subject: { kind: 'member', memberId: 'm', name: 'M' }, createdAt: '2026-10-01T00:00:00Z' });
    expect(expiredForCoach(old, new Date('2026-12-06T00:00:00Z'))).toBe(true);
    expect(expiredForCoach({ ...old, subject: { kind: 'self' } }, new Date('2026-12-06T00:00:00Z'))).toBe(false);
    expect(expiredForCoach({ ...old, createdAt: '2026-11-20T00:00:00Z' }, new Date('2026-12-06T00:00:00Z'))).toBe(false);
  });
});

describe('S13 共有の中身', () => {
  it('動画・端末のファイルの場所は入れない。骨格は小数3桁・ワールド座標なし', () => {
    const body = buildShareRequest(record(), { memberId: 'm1', coachId: 'c1', stills: [], note: '  見てください ' });
    expect(body).toMatchObject({ memberId: 'm1', coachId: 'c1', stroke: 'serve', note: '見てください' });
    const json = JSON.stringify(body);
    expect(json).not.toContain('file://');
    expect(json).not.toContain('videoUri');
    expect(body.track.frames[0].world).toBeUndefined();
    // 結果のコマ番号がそのまま使えるよう、上限内なら間引かない
    expect(body.track.frames).toHaveLength(track.frames.length);
    expect(String(body.track.frames[0].landmarks[0].x).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(3);
  });

  it('coachId を省くと施設宛て（本文に入れない）', () => {
    const body = buildShareRequest(record(), { memberId: 'm1', stills: [] });
    expect('coachId' in body).toBe(false);
  });

  it('静止画は6枚・各200KBまで、ひとことは500字まで', () => {
    const small = { t: 0.5, jpegBase64: 'AAAA' };
    expect(() => buildShareRequest(record(), { memberId: 'm', stills: Array(7).fill(small) })).toThrow(ShareValidationError);
    const big = { t: 0.5, jpegBase64: 'A'.repeat(Math.ceil(((MAX_STILL_BYTES + 10) * 4) / 3)) };
    expect(() => buildShareRequest(record(), { memberId: 'm', stills: [big] })).toThrow(ShareValidationError);
    expect(() => buildShareRequest(record(), { memberId: 'm', stills: [], note: 'あ'.repeat(501) })).toThrow(ShareValidationError);
    expect(() => buildShareRequest(record(), { memberId: '', stills: [] })).toThrow(ShareValidationError);
    expect(base64Bytes('AAAA')).toBe(3);
    expect(base64Bytes('AA==')).toBe(1);
  });

  it('静止画のコマは最大6、時刻順、重複なし', () => {
    const ts = stillCandidates(stiff);
    expect(ts.length).toBeLessThanOrEqual(6);
    expect([...ts].sort((a, b) => a - b)).toEqual(ts);
    expect(new Set(ts).size).toBe(ts.length);
  });

  it('thinTrack は上限を超えたときだけ間引き、fps も合わせる', () => {
    const t = thinTrack(track, { maxFrames: 60 });
    expect(t.frames.length).toBeLessThanOrEqual(61);
    expect(t.fps).toBeLessThan(track.fps);
  });
});

describe('S14 受信一覧', () => {
  const item = (id: string, over: Partial<ShareListItem> = {}): ShareListItem => ({
    id,
    memberId: `m${id}`,
    memberName: `会員${id}`,
    stroke: 'serve',
    createdAt: `2026-12-0${id}T00:00:00Z`,
    counts: { alert: 0, caution: 0 },
    unread: false,
    waiting: false,
    ...over,
  });
  const list = [item('1', { unread: true }), item('2', { waiting: true }), item('3'), item('4', { stroke: 'forehand', memberId: 'm1' })];

  it('タブの件数と絞り込み', () => {
    expect(tabCounts(list)).toEqual({ unread: 1, waiting: 1, all: 4 });
    expect(filterInbox(list, 'unread').map((s) => s.id)).toEqual(['1']);
    expect(filterInbox(list, 'all', { memberId: 'm1' }).map((s) => s.id)).toEqual(['1', '4']);
    expect(filterInbox(list, 'all', { stroke: 'forehand' }).map((s) => s.id)).toEqual(['4']);
    // 未読 → 返信待ち → 新しい順
    expect(filterInbox(list, 'all').map((s) => s.id)).toEqual(['1', '2', '4', '3']);
  });

  it('会員の候補は重複なし、「すべて」では対応済みを下に分ける', () => {
    expect(memberOptions(list).map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    const s = splitHandled(list);
    expect(s.open.map((x) => x.id)).toEqual(['1', '2']);
    expect(s.handled.map((x) => x.id)).toEqual(['3', '4']);
  });
});

describe('S15 書き込み', () => {
  it('矢印は3本の2点線（角度の3点線と区別できる）', () => {
    const s = shapeToStrokes('arrow', [
      [0.1, 0.1],
      [0.5, 0.5],
    ]);
    expect(s).toHaveLength(3);
    expect(s.every((x) => x.length === 2)).toBe(true);
  });

  it('円は閉じた折れ線、角度は3点、座標は0〜1に収める', () => {
    const c = shapeToStrokes('circle', [
      [0.5, 0.5],
      [0.6, 0.5],
    ])[0];
    expect(c).toHaveLength(33);
    expect(c[0]).toEqual(c[32]);
    const a = shapeToStrokes('angle', [
      [0, 0],
      [1.5, -0.2],
      [0.5, 0.5],
    ])[0];
    expect(a).toHaveLength(3);
    expect(a[1]).toEqual([1, 0]);
    expect(shapeToStrokes('angle', [[0, 0]])).toEqual([]);
  });

  it('角度は画面の縦横比を戻して測る', () => {
    expect(angleDeg([1, 0], [0, 0], [0, 1])).toBeCloseTo(90);
    expect(angleDeg([1, 0], [0, 0], [1, 1], 1)).toBeCloseTo(45);
  });

  it('1コメント1色：色ごとにまとめる。空の図形は送らない', () => {
    const out = splitByColor([
      { color: 'cyan', strokes: [[[0, 0], [1, 1]]] },
      { color: 'lime', strokes: [[[0, 0], [0.5, 0.5]]] },
      { color: 'cyan', strokes: [[[0.2, 0.2], [0.3, 0.3]]] },
    ]);
    expect(out.map((d) => d.color)).toEqual(['cyan', 'lime']);
    expect(out[0].strokes).toHaveLength(2);
    expect(makeDrawing('cyan', [[[0, 0]]])).toBeNull();
  });
});

describe('表示の書式', () => {
  it('時刻', () => {
    expect(formatClock(2.134)).toBe('0:02.13');
    expect(formatClock(62.5)).toBe('1:02.50');
    expect(formatSec(1.236)).toBe('1.24');
  });
});

describe('ゲート3 D1・D3：確かめ待ちのルールと「問題なし」の出し方', () => {
  const waist = (over: Partial<RuleJudgement>) => j({ ruleId: 'serve_trunk_extension', metric: 'trunk_extension_world_max', ...over });

  it('確かめ待ちのルールの注意・要確認は、信頼度が高くても「参考」', () => {
    expect(displayLevel(waist({ level: 'alert', pendingVerification: true }), 'high')).toBe('reference');
    expect(displayLevel(waist({ level: 'caution', pendingVerification: true }), 'medium')).toBe('reference');
  });

  it('古い結果（pendingVerification なし）の腰の「問題なし」は、ruleId で「測れない（確認中）」にする', () => {
    const old = waist({ level: 'ok', value: 10 });
    expect(isPendingVerification(old)).toBe(true);
    expect(effectiveLevel(old)).toBe('unknown');
    expect(displayLevel(old, 'high')).toBe('unknown');
    expect(judgementText(old, SIDE, defaultRules)).toBe(missing.pendingVerification.text);
    // rules.json で解除された（false）結果は従来どおり
    expect(displayLevel(waist({ level: 'ok', pendingVerification: false }), 'high')).toBe('ok');
  });

  it('目安内（unknown・理由なし）は確認中の文、理由があればその理由の文', () => {
    expect(judgementText(waist({ level: 'unknown', pendingVerification: true }), SIDE, defaultRules)).toBe(missing.pendingVerification.text);
    expect(judgementText(waist({ level: 'unknown', pendingVerification: true, reason: 'low_confidence' }), SIDE, defaultRules)).toBe(
      unknownReasonText.low_confidence,
    );
  });

  it('参考の文には「参考」の添え書きが付く。優先の3点には入れない', () => {
    expect(judgementText(waist({ level: 'alert', value: 40, pendingVerification: true }), SIDE, defaultRules)).toContain(
      missing.pendingVerification.reference,
    );
    const r = analyzeSwing(idealServe({ view: 'back' }, { trunkExtensionMax: 40, trunkLateralTiltMax: 50 }), BACK_SERVE, defaultRules);
    const prio = priorityItems(withConfidence(r, 'high'));
    expect(prio.some((x) => x.ruleId === 'serve_trunk_extension' || x.ruleId === 'serve_trunk_lateral_tilt')).toBe(false);
  });

  it('D3：問題なしが0件・信頼度が低・参考があるときは「目立つ傾向は見つかりませんでした」を出さない', () => {
    const zero = { alert: 0, caution: 0, reference: 0, ok: 0 };
    expect(showAllClear(zero, 'high')).toBe(false);
    expect(showAllClear({ ...zero, ok: 3 }, 'high')).toBe(true);
    expect(showAllClear({ ...zero, ok: 3 }, 'medium')).toBe(true);
    expect(showAllClear({ ...zero, ok: 3 }, 'low')).toBe(false);
    expect(showAllClear({ ...zero, ok: 3 }, 'none')).toBe(false);
    expect(showAllClear({ ...zero, ok: 3, reference: 1 }, 'high')).toBe(false);
    expect(showAllClear({ ...zero, ok: 3, caution: 1 }, 'high')).toBe(false);
  });

  it('一覧の件数（metaCounts）は、確かめ待ちの注意・要確認を reference に数える', () => {
    const r = analyzeSwing(idealServe({ view: 'back' }, { trunkExtensionMax: 40, trunkLateralTiltMax: 50 }), BACK_SERVE, defaultRules);
    const c = metaCounts(r);
    expect(c.reference).toBe(2);
    const raw = [...r.injuryRisks, ...r.efficiency];
    expect(c.alert).toBe(raw.filter((x) => x.level === 'alert').length - 2);
  });
});

describe('共有の本文の事前チェック（サーバーの 400 を避ける）・D10', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 0xff, 0xd9]).toString('base64');
  it('JPEG の形（SOI で始まり EOI で終わる）だけを通す', () => {
    expect(looksLikeJpeg(jpeg)).toBe(true);
    for (let pad = 0; pad < 3; pad++) {
      const b = Buffer.from([0xff, 0xd8, 0xff, ...Array(pad).fill(7), 0xff, 0xd9]).toString('base64');
      expect(looksLikeJpeg(b)).toBe(true);
    }
    expect(looksLikeJpeg(Buffer.from('\x89PNG....').toString('base64'))).toBe(false);
    expect(looksLikeJpeg(Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString('base64'))).toBe(false);
  });

  it('result の文字列の長さ・入れ子の深さ。本物の結果はサーバーの制限（2,000字・12段）に収まる', () => {
    expect(resultShape({ a: { b: ['x'.repeat(5)] } })).toEqual({ maxString: 5, depth: 3 });
    const shape = resultShape(result);
    expect(shape.maxString).toBeLessThanOrEqual(2000);
    expect(shape.depth).toBeLessThanOrEqual(12);
  });

  it('JPEG でない静止画・長すぎる文字列の result は送る前に止める。件数は確かめ待ちを reference に数える', () => {
    const rec = record();
    expect(() => buildShareRequest(rec, { memberId: 'm', stills: [{ t: 0, jpegBase64: 'iVBORw0KGgo=' }] })).toThrow(ShareValidationError);
    const long = record({ result: { ...result, engineVersion: 'x'.repeat(2001) } });
    expect(() => buildShareRequest(long, { memberId: 'm', stills: [] })).toThrow(ShareValidationError);
    const body = buildShareRequest(rec, { memberId: 'm', stills: [{ t: 0, jpegBase64: jpeg }] });
    expect((body.result.overall.counts as Record<string, number>).reference).toBeTypeOf('number');
  });

  it('D10：18歳未満の本人（user.minor）の自分の解析はジュニア扱い', () => {
    expect(isJuniorSubject({ kind: 'self' }, 'member')).toBe(false);
    expect(isJuniorSubject({ kind: 'self' }, 'member', true)).toBe(true);
    expect(isJuniorSubject(undefined, 'member', true)).toBe(true);
  });
});
