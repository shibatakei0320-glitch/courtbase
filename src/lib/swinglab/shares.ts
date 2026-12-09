import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "../db";
import type { Member } from "@prisma/client";
import { familyOf } from "../family";
import { audit } from "../audit";
import type { AppUser } from "./auth";
import { ApiError } from "./http";
import { isMinor } from "./consent";

/*
 * 共有の見える範囲（product-spec §4.5）
 * - 会員：自分と18歳未満の子ども（保護者→子）の共有。保護者とひも付いていても18歳以上の子は本人の扱いで、保護者は見ない（CEO決定 S8）
 * - コーチ：自分宛て・自分が送ったもの。施設宛て（コーチを選ばずに共有されたもの）は担当クラスを持つスタッフとオーナーだけ。退会した会員の共有は見えない
 * - 管理者でも、宛先でなければ中身は見ない（管理画面には件数・日時のみ）
 */
export const fullName = (m: { lastName: string; firstName: string }) => `${m.lastName} ${m.firstName}`.trim();

/**
 * SwingLab の家族（CEO決定 S8）：ログイン中の会員と、その18歳未満の子ども（退会者を除く）。本人が先頭。
 * 保護者が代わりに共有の作成・同意の変更・取り消し・削除・閲覧をできるのは18歳未満の子だけ。
 * 18歳以上の子は guardianId があっても本人の扱い（自分のアカウントで操作する）。
 * courtbase 全体の familyOf（欠席連絡・振替などの家族機能）は変えない。
 */
export async function swingFamilyOf(me: Pick<Member, "id">, now = new Date()) {
  const [self, ...children] = await familyOf(me);
  return [self, ...children.filter((c) => isMinor(c, now))];
}

/** SwingLab の家族の中の会員か確認して返す（他人・18歳以上の子の会員IDは null） */
export async function swingFamilyMember(me: Pick<Member, "id">, memberId: string | null | undefined) {
  return (await swingFamilyOf(me)).find((m) => m.id === (memberId || me.id)) ?? null;
}

export async function familyIds(memberId: string) {
  return (await swingFamilyOf({ id: memberId })).map((m) => m.id);
}

/** 保護者を名乗れるのは18歳未満の子の保護者だけ（一覧・本体の guardianName 用） */
export const guardianNameOf = (m: { birthDate: Date | null; guardianId: string | null; guardian: { lastName: string; firstName: string } | null }) =>
  m.guardian && isMinor(m) ? fullName(m.guardian) : null;

/**
 * 施設宛て（コーチ指定なし）の共有の中身を見られるか（CEO決定）：
 * 担当クラス（有効なクラスの coachId）を持つスタッフ＝コーチと、オーナーだけ。事務・担当クラスのない管理者は見られない
 * （管理画面の SwingLab共有一覧の件数・日時の表示と、管理者の削除はこれとは別で従来どおり）
 */
/** SwingLab の「コーチ」＝在籍中で、オーナーか有効なクラスの担当（/me の coaches・共有の coachId もこの範囲：CEO決定 S6） */
export const swingCoachWhere: Prisma.StaffWhereInput = { active: true, OR: [{ role: "OWNER" }, { classes: { some: { active: true } } }] };

/** スタッフの送付（コーチ→会員）とコメントは swingCoachWhere の範囲だけ（CEO決定）。範囲外は 403 not_coach */
export async function isSwingCoach(staffId: string): Promise<boolean> {
  return Boolean(await db.staff.findFirst({ where: { AND: [{ id: staffId }, swingCoachWhere] }, select: { id: true } }));
}
export async function assertSwingCoach(staffId: string) {
  if (!(await isSwingCoach(staffId))) throw new ApiError(403, "not_coach", "SwingLab で送付・コメントできるのは、担当クラスを持つコーチとオーナーです");
}

export async function canSeeFacilityShares(staff: { id: string; role: string }): Promise<boolean> {
  if (staff.role === "OWNER") return true;
  return Boolean(await db.schoolClass.findFirst({ where: { coachId: staff.id, active: true }, select: { id: true } }));
}

export async function visibleWhere(u: AppUser): Promise<Prisma.SwingShareWhereInput> {
  if (u.kind === "member") return { memberId: { in: await familyIds(u.member.id) } };
  const or: Prisma.SwingShareWhereInput[] = [{ coachId: u.staff.id }, { createdByStaffId: u.staff.id }];
  if (await canSeeFacilityShares(u.staff)) or.push({ toFacility: true });
  return { member: { status: { not: "WITHDRAWN" } }, OR: or };
}

/** 見られる共有の条件（id つき）。見られなければ呼び出し側で 404 にする（存在を知らせない） */
export async function visibleShareWhere(u: AppUser, id: string): Promise<Prisma.SwingShareWhereInput> {
  return { AND: [{ id }, await visibleWhere(u)] };
}

/** 誰がしたかを AuditLog に残す（内容は残さない）。会員は staffId なしで detail に会員ID */
export async function auditApp(u: AppUser, action: string, target?: string, detail?: string) {
  try {
    if (u.kind === "staff") await audit(u.staff.id, action, target, detail);
    else await audit(null, action, target, [`member:${u.member.id}`, detail].filter(Boolean).join(" "));
  } catch (e) {
    console.error("[swinglab audit]", e);
  }
}

/** 相手側の新しい書き込みがあり、自分が開いていない */
export function flags(
  u: AppUser,
  s: { lastMemberAt: Date | null; lastCoachAt: Date | null; memberReadAt: Date | null; coachReadAt: Date | null },
) {
  const [other, mine, read] =
    u.kind === "member" ? [s.lastCoachAt, s.lastMemberAt, s.memberReadAt] : [s.lastMemberAt, s.lastCoachAt, s.coachReadAt];
  return {
    unread: Boolean(other && (!read || other > read)),
    // 返信待ち：相手が最後に書き、自分がまだ返していない
    waiting: Boolean(other && (!mine || other > mine)),
  };
}
