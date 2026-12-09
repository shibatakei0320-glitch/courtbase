import "server-only";
import type { Staff } from "@prisma/client";
import { db } from "./db";
import { hashPassword, verifyPassword } from "./password";
import { audit } from "./audit";

/*
 * スタッフのメール＋パスワード検証（管理画面のログインと SwingLab アプリのログインで共通）
 * - 5回失敗で15分ロック
 * - 存在しないメールでも同程度の時間をかける（ユーザー列挙対策）
 */
export const MAX_FAILS = 5;
export const LOCK_MIN = 15;

let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword("dummy-password-0"));

export type StaffLoginResult =
  | { ok: true; staff: Staff }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "locked"; lockedUntil: Date };

/** 成功時は失敗回数を戻し、最終ログイン日時を更新する（セッション作成・成功の操作ログは呼び出し側） */
export async function checkStaffPassword(emailRaw: string, password: string, auditPrefix = "login"): Promise<StaffLoginResult> {
  const email = emailRaw.trim().toLowerCase();
  const staff = email ? await db.staff.findUnique({ where: { email } }) : null;
  if (!staff || !staff.active) {
    await verifyPassword(password, await getDummyHash());
    return { ok: false, reason: "invalid" };
  }
  if (staff.lockedUntil && staff.lockedUntil > new Date()) {
    return { ok: false, reason: "locked", lockedUntil: staff.lockedUntil };
  }
  if (!(await verifyPassword(password, staff.passwordHash))) {
    const fails = staff.failedLoginCount + 1;
    const locked = fails >= MAX_FAILS;
    const lockedUntil = locked ? new Date(Date.now() + LOCK_MIN * 60_000) : null;
    await db.staff.update({ where: { id: staff.id }, data: { failedLoginCount: locked ? 0 : fails, lockedUntil } });
    await audit(staff.id, locked ? `${auditPrefix}.locked` : `${auditPrefix}.failed`, staff.email);
    // ロックがかかった回も「正しくありません」と返す（次の試行からロック中と伝える。従来どおり）
    return { ok: false, reason: "invalid" };
  }
  const updated = await db.staff.update({ where: { id: staff.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  return { ok: true, staff: updated };
}
