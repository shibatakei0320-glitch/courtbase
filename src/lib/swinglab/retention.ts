import "server-only";
import { db } from "../db";

/*
 * SwingLab の保存期間（cron から毎日）
 * - 共有：最終更新（共有・コメント）から2年で削除（静止画・コメント・書き込みも一緒に消える）
 * - 退会（WITHDRAWN）した会員の共有：会員情報の最終更新から30日で削除（退会日の列がないための近似）
 * - 期限切れのアプリのトークン・ログインコードを掃除
 */
export async function purgeSwingLab(now = new Date()) {
  const twoYearsAgo = new Date(now);
  twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 2);
  const [expired, withdrawn, tokens, codes] = await db.$transaction([
    db.swingShare.deleteMany({ where: { updatedAt: { lt: twoYearsAgo } } }),
    db.swingShare.deleteMany({ where: { member: { status: "WITHDRAWN", updatedAt: { lt: new Date(now.getTime() - 30 * 86400_000) } } } }),
    db.swingAppToken.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.swingAuthCode.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86400_000) } } }),
  ]);
  if (expired.count || withdrawn.count) {
    await db.auditLog.create({ data: { action: "swinglab.retention.delete", detail: `2年経過:${expired.count} 退会:${withdrawn.count}` } });
  }
  return { expiredShares: expired.count, withdrawnShares: withdrawn.count, tokens: tokens.count, codes: codes.count };
}
