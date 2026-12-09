import { db } from "@/lib/db";
import { handle, json, requireAppUser } from "@/lib/swinglab/http";
import { auditApp, familyIds } from "@/lib/swinglab/shares";
import { assertCanWrite } from "@/lib/swinglab/consent";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/swinglab/me/data：自分の SwingLab のデータをサーバーから全部消す（取り消せない）
 * 会員（保護者）：自分と子どもの共有（骨格・数値・静止画・書き込み・コメント）と、未使用のログインコード
 * コーチ：自分のコメント・書き込みとプッシュ通知の登録（会員の持ち物である共有は消さない）
 * ログイン（このトークン）は残す。courtbase の会員の籍は消さない
 */
export const DELETE = handle(async (req: Request) => {
  const u = await requireAppUser(req);
  assertCanWrite(u); // 18歳未満の子ども本人のトークンでは消せない（保護者のアカウントで消す。端末内のデータはアプリ側で消せる）
  if (u.kind === "member") {
    const ids = await familyIds(u.member.id);
    const [shares, comments] = await db.$transaction([
      db.swingShare.deleteMany({ where: { memberId: { in: ids } } }),
      db.swingComment.deleteMany({ where: { memberId: u.member.id } }),
      db.swingAuthCode.deleteMany({ where: { memberId: u.member.id } }),
    ]);
    await auditApp(u, "swinglab.data.delete", undefined, `shares:${shares.count}`);
    return json({ ok: true, deleted: { shares: shares.count, comments: comments.count } });
  }
  const [comments, pushTokens] = await db.$transaction([
    db.swingComment.deleteMany({ where: { staffId: u.staff.id } }),
    db.swingPushToken.deleteMany({ where: { staffId: u.staff.id } }),
  ]);
  await auditApp(u, "swinglab.data.delete", undefined, `comments:${comments.count}`);
  return json({ ok: true, deleted: { comments: comments.count, pushTokens: pushTokens.count } });
});
