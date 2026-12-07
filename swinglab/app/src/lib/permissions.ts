/**
 * 書けるかどうか（共有・コメント・取り消し）の判断（React に依存しない純粋な関数。単体テストあり）。
 * state/app.tsx の writeBlock と、各画面のボタンの出し分けで使う。
 */
export type Role = 'guest' | 'member' | 'staff';
/** null なら書ける。'junior'：18歳未満の本人（閲覧のみ）、'not_coach'：担当クラスのないスタッフ */
export type WriteBlock = null | 'junior' | 'not_coach';

/** /me・exchange の user から、書けない理由を決める（readOnly・canCoach が無いときは書ける側＝サーバーが未対応のとき） */
export function writeBlockOf(role: Role, user: { readOnly?: boolean; canCoach?: boolean } | null | undefined): WriteBlock {
  if (role === 'member' && user?.readOnly === true) return 'junior';
  if (role === 'staff' && user?.canCoach === false) return 'not_coach';
  return null;
}

/** S15 ビューアの「この場面にコメント」を出すか（qa D11：子ども本人・担当なしスタッフには出さない） */
export function canCommentOnFrame(block: WriteBlock): boolean {
  return block == null;
}
