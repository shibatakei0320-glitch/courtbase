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

/**
 * 保護者が「子ども」として解析したものを、いまも保護者として扱えるか（CEO 決定 S8）。
 * /me の children は18歳未満の子だけなので、18歳になった子（や、ひも付きが外れた子）は含まれない。
 * - 'linked'：扱える（子ども以外の解析も対象外としてこちら）
 * - 'not_linked'：children を取得できていて、その子が居ない
 * - 'pending'：children をまだ取得できていない（/me の読み込み中・失敗）。決めつけず判定を待つ
 */
export type ChildLink = 'linked' | 'not_linked' | 'pending';

export function childLinkStatus(
  subject: { kind: string; memberId?: string } | null | undefined,
  children: { id: string }[] | null | undefined,
): ChildLink {
  if (!subject || subject.kind !== 'child') return 'linked';
  if (!children) return 'pending';
  return children.some((c) => c.id === subject.memberId) ? 'linked' : 'not_linked';
}

/** 一覧の絞り込み（人の切り替え）が、いまの候補に無くなったら「すべて」に戻す */
export function validProfile(profile: string, keys: string[]): string {
  return keys.includes(profile) ? profile : 'all';
}
