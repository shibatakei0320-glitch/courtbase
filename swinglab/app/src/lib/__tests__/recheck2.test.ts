/**
 * 再チェック第2回（qa-report R2-3）の開発部の残り：D7・D9・D11・D12。
 */
import { describe, expect, it } from 'vitest';

import { defaultRules } from '../../analysis/defaultRules';
import { analyzeSwing } from '../../analysis/engine';
import type { RuleJudgement } from '../../analysis/types';
import { stiffKneeServe } from '../../analysis/__tests__/fixtures/synth';
import { attentionMarkers } from '../markers';
import { canCommentOnFrame, childLinkStatus, validProfile, writeBlockOf } from '../permissions';
import { judgedValueText, judgementText, shareBadgeCounts, shareBadges, valueText } from '../present';
import { isWipedKey } from '../../storage/wipeKeys';
import { frameAtTime, resultOnTrack, roundTrack, thinTrack } from '../track';

const SIDE = { stroke: 'serve', hand: 'right', view: 'side' } as const;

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

describe('D7：間引いた共有トラックのコマ番号', () => {
  // 240fps・4秒 = 961 コマ → 上限 900 を超えるので 2 コマに1つ（481 コマ）
  const track = stiffKneeServe({ fps: 240, duration: 4 });
  const result = analyzeSwing(track, SIDE, defaultRules);
  const thin = thinTrack(track);

  it('前提：961 → 481 コマに間引かれる', () => {
    expect(track.frames.length).toBe(961);
    expect(thin.frames.length).toBe(481);
  });

  it('最初に開くコマ（打球）は時刻で引き直す。元の番号のままだと別の時刻になる', () => {
    const impactT = track.frames[result.phases.impactFrame].t;
    const on = resultOnTrack(result, thin);
    expect(on.phases.impactFrame).toBe(frameAtTime(thin, impactT));
    expect(Math.abs(thin.frames[on.phases.impactFrame].t - impactT)).toBeLessThanOrEqual(1 / 240 + 1e-6);
    // 直す前の不具合の再現：元の番号を間引き後に使うと時刻がずれる
    const wrong = thin.frames[Math.min(thin.frames.length - 1, result.phases.impactFrame)]?.t ?? Infinity;
    expect(Math.abs(wrong - impactT)).toBeGreaterThan(0.1);
  });

  it('注目マーカー・場面の帯も間引き後のコマの時刻にそろう', () => {
    const on = resultOnTrack(result, thin);
    const ms = attentionMarkers(on);
    expect(ms.length).toBeGreaterThan(0);
    for (const m of ms) expect(Math.abs(thin.frames[m.frame].t - m.t)).toBeLessThanOrEqual(1 / 240 + 1e-6);
    for (const r of on.phases.ranges) {
      expect(Math.abs(thin.frames[r.startFrame].t - r.startT)).toBeLessThanOrEqual(1 / 240 + 1e-6);
      expect(r.endFrame).toBeLessThan(thin.frames.length);
    }
    expect(on.phases.loadingStartFrame).toBeLessThanOrEqual(on.phases.loadingEndFrame);
    expect(on.phases.loadingEndFrame).toBeLessThanOrEqual(on.phases.impactFrame);
  });

  it('間引いていないトラックでは番号は変わらない', () => {
    const small = stiffKneeServe();
    const r = analyzeSwing(small, SIDE, defaultRules);
    const on = resultOnTrack(r, thinTrack(small));
    expect(on.phases.impactFrame).toBe(r.phases.impactFrame);
    expect(on.phases.loadingEndFrame).toBe(r.phases.loadingEndFrame);
    expect(on.keyFrames.map((k) => k.frame)).toEqual(r.keyFrames.map((k) => k.frame));
    expect(resultOnTrack(r, roundTrack(small)).phases.ranges).toEqual(r.phases.ranges);
  });
});

describe('D9：表示の丸めと判定を食い違わせない', () => {
  it('膝 15.4°（15°以下で注意・判定は問題なし）は「15°」でなく「15.4°」', () => {
    const x = j({ value: 15.4, caution: 15, alert: 5, level: 'ok' });
    expect(valueText(x.metric, x.value)).toBe('15°');
    expect(judgedValueText(x)).toBe('15.4°');
  });

  it('丸めても判定と合うときはふだんの桁のまま', () => {
    expect(judgedValueText(j({ value: 14.6, caution: 15, alert: 5, level: 'caution' }))).toBe('15°');
    expect(judgedValueText(j({ value: 15, caution: 15, alert: 5, level: 'caution' }))).toBe('15°');
    expect(judgedValueText(j({ value: 30.2 }))).toBe('30°');
    expect(judgedValueText(j({ value: null }))).toBe('—');
  });

  it('「以上」の向き：29.6°（30°以上で注意）は「29.6°」、手首 -0.3°（0°以上で注意）は「-0.3°」', () => {
    expect(judgedValueText(j({ direction: 'above', value: 29.6, caution: 30, alert: 45 }))).toBe('29.6°');
    const wrist = j({ metric: 'wrist_flexion_at_impact', direction: 'above', value: -0.3, caution: 0, alert: 20 });
    expect(valueText(wrist.metric, wrist.value)).toBe('-0°');
    expect(judgedValueText(wrist)).toBe('-0.3°');
  });

  it('% の指標（scale 100）でも同じ', () => {
    const x = j({ metric: 'wrist_lead_at_impact', direction: 'above', value: 0.296, caution: 0.3, alert: 0.5 });
    expect(judgedValueText(x)).toBe('29.6%');
  });

  it('「何が見えたか」の文の値も同じ整え方', () => {
    const x = j({ value: 5.4, caution: 15, alert: 5, level: 'caution' });
    const t = judgementText(x, SIDE, defaultRules);
    expect(t).toContain('5.4°');
  });
});

describe('D11：「この場面にコメント」を出す人', () => {
  it('18歳未満の本人・担当クラスのないスタッフには出さない', () => {
    expect(writeBlockOf('member', { readOnly: true })).toBe('junior');
    expect(writeBlockOf('staff', { canCoach: false })).toBe('not_coach');
    expect(canCommentOnFrame(writeBlockOf('member', { readOnly: true }))).toBe(false);
    expect(canCommentOnFrame(writeBlockOf('staff', { canCoach: false }))).toBe(false);
  });

  it('会員・保護者・担当のあるコーチ（項目が無いサーバーも）には出す', () => {
    expect(canCommentOnFrame(writeBlockOf('member', { readOnly: false }))).toBe(true);
    expect(canCommentOnFrame(writeBlockOf('member', {}))).toBe(true);
    expect(canCommentOnFrame(writeBlockOf('staff', { canCoach: true }))).toBe(true);
    expect(canCommentOnFrame(writeBlockOf('staff', {}))).toBe(true);
  });
});

describe('D12：古いエンジンで送った共有の札', () => {
  // エンジン 0.1.0：pendingVerification が無く、腰の注意がサーバーの caution に入っている
  const old = {
    injuryRisks: [
      j({ ruleId: 'serve_trunk_extension', metric: 'trunk_extension_max', bodyRegion: 'lower_back', direction: 'above', level: 'caution', value: 40, caution: 35, alert: 50 }),
      j({ value: 10, level: 'alert' }),
    ],
    efficiency: [],
  };
  const server = { alert: 1, caution: 1 };

  it('中身があれば数え直し、腰の注意は「参考」にする', () => {
    expect(shareBadgeCounts(server, old)).toEqual({ alert: 1, caution: 0, reference: 1 });
    expect(shareBadges(shareBadgeCounts(server, old), false)).toEqual([
      { level: 'alert', count: 1 },
      { level: 'reference', count: 1 },
    ]);
  });

  it('中身が無ければサーバーの件数のまま。信頼度「低」はまとめて「参考」', () => {
    expect(shareBadgeCounts(server)).toEqual({ alert: 1, caution: 1, reference: 0 });
    expect(shareBadges({ alert: 1, caution: 2, reference: 1 }, true)).toEqual([{ level: 'reference', count: 4 }]);
    expect(shareBadges({ alert: 0, caution: 0, reference: 0 }, false)).toEqual([]);
  });
});

describe('「SwingLabのデータを削除」で消すキー（CEO 決定：共有のキャッシュも消す）', () => {
  it('解析と共有のキャッシュ（share-<id>・shares-<box>・share-badges）を消す。設定は残す', () => {
    for (const k of ['record-1.json', 'index.json', 'outbox.json', 'share-abc.json', 'shares-inbox.json', 'shares-mine', 'share-badges.json', 'share-badges']) {
      expect(isWipedKey(k)).toBe(true);
    }
    for (const k of ['settings.json', 'settings', 'token', 'recordless.json', 'indexes.json']) expect(isWipedKey(k)).toBe(false);
  });
});

describe('サーバーの counts.reference（参考の件数）を優先', () => {
  const old = {
    injuryRisks: [
      j({ ruleId: 'serve_trunk_extension', metric: 'trunk_extension_max', direction: 'above', level: 'caution', value: 40, caution: 35, alert: 50 }),
    ],
    efficiency: [],
  };
  it('reference を返すサーバーなら、中身や端末の数え直しよりサーバーの件数', () => {
    const server = { alert: 0, caution: 0, reference: 2 };
    expect(shareBadgeCounts(server, old)).toEqual({ alert: 0, caution: 0, reference: 2 });
    expect(shareBadgeCounts(server, null, { alert: 0, caution: 1, reference: 0 })).toEqual({ alert: 0, caution: 0, reference: 2 });
    expect(shareBadgeCounts({ alert: 0, caution: 0, reference: 0 }, old)).toEqual({ alert: 0, caution: 0, reference: 0 });
  });
  it('reference が無い古いサーバー：中身 → 端末の数え直し → サーバーの件数の順', () => {
    expect(shareBadgeCounts({ alert: 0, caution: 1 }, old)).toEqual({ alert: 0, caution: 0, reference: 1 });
    expect(shareBadgeCounts({ alert: 0, caution: 1 }, null, { alert: 0, caution: 0, reference: 1 })).toEqual({ alert: 0, caution: 0, reference: 1 });
    expect(shareBadgeCounts({ alert: 0, caution: 1 })).toEqual({ alert: 0, caution: 1, reference: 0 });
  });
});

describe('S8：18歳以上の子は /me の children に出ない', () => {
  it('children に居ない子の解析は、保護者として扱わない（共有を止める）', () => {
    const kids = [{ id: 'c1' }];
    expect(childLinkStatus({ kind: 'child', memberId: 'c1' }, kids)).toBe('linked');
    expect(childLinkStatus({ kind: 'child', memberId: 'c2' }, kids)).toBe('not_linked');
    expect(childLinkStatus({ kind: 'child', memberId: 'c2' }, [])).toBe('not_linked');
    expect(childLinkStatus({ kind: 'self' }, [])).toBe('linked');
    expect(childLinkStatus({ kind: 'member', memberId: 'm1' }, [])).toBe('linked');
  });
  it('children が未取得（/me の読み込み中・失敗）なら決めつけず「判定待ち」', () => {
    expect(childLinkStatus({ kind: 'child', memberId: 'c1' }, undefined)).toBe('pending');
    expect(childLinkStatus({ kind: 'child', memberId: 'c1' }, null)).toBe('pending');
    // 子ども以外の解析は待たない
    expect(childLinkStatus({ kind: 'self' }, undefined)).toBe('linked');
    expect(childLinkStatus(undefined, undefined)).toBe('linked');
  });
  it('選んでいた子が候補から消えたら「すべて」に戻す', () => {
    expect(validProfile('child:c2', ['all', 'self', 'child:c1'])).toBe('all');
    expect(validProfile('child:c1', ['all', 'self', 'child:c1'])).toBe('child:c1');
  });
});
