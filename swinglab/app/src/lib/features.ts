/**
 * 機能の出し分け（feature flag）。React に依存しない純粋な関数（単体テストあり）。
 *
 * ラリー分析（CEO 決定 2026-12-17「ラリー分析・品質チェック第1回への対応」）
 * - 撮ったままの実動画（昼・夜）で誤った球速 0件を確かめるまでは、コーチ・スタッフだけの試験機能。
 *   会員・保護者・ジュニア・ログインなしの入口（S02 の「＋新しく解析」・「解析する」タブ・2択の画面）には出さない。
 * - 会員に開けるときは、ビルドの環境変数 EXPO_PUBLIC_RALLY_AUDIENCE=all にする（コードは変えない）。
 * - 試験中はスタッフから会員への送付（S27「会員に送る」）も止める（会員は検証前の数値を見ない）。
 *   開けるときは EXPO_PUBLIC_RALLY_STAFF_SEND=on（サーバーも SWINGLAB_RALLY_MEMBERS=on）にする。
 */
import type { Role } from './permissions';

export type RallyAudience = 'staff' | 'all';

export type RallyFlags = {
  /** ラリー分析を使える人：'staff'（試験中：コーチ・スタッフだけ）／'all'（会員にも開ける） */
  audience: RallyAudience;
  /** スタッフから会員にラリーの記録を送れるか */
  staffSend: boolean;
};

/** 環境変数から読む（Expo は EXPO_PUBLIC_* をビルド時に埋め込む。書き方は process.env.名前 のままにする） */
export function rallyFlagsFrom(env: { audience?: string; staffSend?: string }): RallyFlags {
  return {
    audience: env.audience === 'all' ? 'all' : 'staff',
    staffSend: env.staffSend === 'on',
  };
}

export const RALLY_FLAGS: RallyFlags = rallyFlagsFrom({
  audience: process.env.EXPO_PUBLIC_RALLY_AUDIENCE,
  staffSend: process.env.EXPO_PUBLIC_RALLY_STAFF_SEND,
});

/** ラリー分析（撮る・選ぶ・結果を見る）を使えるか */
export function rallyAvailable(role: Role, flags: RallyFlags = RALLY_FLAGS): boolean {
  return role === 'staff' || flags.audience === 'all';
}

/** 試験中の札を出すか（スタッフだけに開けているとき） */
export function rallyIsTrial(flags: RallyFlags = RALLY_FLAGS): boolean {
  return flags.audience !== 'all';
}

/**
 * ラリーの記録を共有（送る）できるか。会員→コーチは会員に開けたときだけ。スタッフ→会員は staffSend のとき。
 * 書き込みの権限（ジュニア本人・担当クラスのないスタッフ）は別に writeBlock で確かめる。
 */
export function rallyShareAllowed(role: Role, flags: RallyFlags = RALLY_FLAGS): boolean {
  if (role === 'staff') return flags.staffSend;
  return flags.audience === 'all';
}
