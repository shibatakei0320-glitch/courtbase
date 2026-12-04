"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { optStr, str, type ActionState } from "@/lib/action";
import { fromJst } from "@/lib/format";
import { callName, lineTo } from "@/lib/family";
import { pushLine } from "@/lib/line-message";
import { BRAND } from "@/lib/brand";
import { WEEKDAYS, enrolledCount, syncClassReservations, todayKey } from "@/lib/school";

function refresh() {
  revalidatePath("/waitlist");
  revalidatePath("/classes", "layout");
  revalidatePath("/enrollments");
}

export async function addWait(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const classId = str(fd, "classId");
  const memberId = str(fd, "memberId");
  if (!classId || !memberId) return { error: "クラスと会員を選んでください" };
  const enrolled = await db.enrollment.findFirst({ where: { classId, memberId, OR: [{ endDate: null }, { endDate: { gte: new Date() } }] } });
  if (enrolled) return { error: "この会員はすでにこのクラスに在籍しています" };
  try {
    await db.classWaitlist.create({ data: { classId, memberId, note: optStr(fd, "note") } });
  } catch {
    return { error: "すでにキャンセル待ちに入っています" };
  }
  await audit(me.id, "waitlist.add", classId, memberId);
  refresh();
  return { ok: "キャンセル待ちに登録しました" };
}

/** 空きが出たことをLINEでお知らせ */
export async function notifyWait(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const w = await db.classWaitlist.findUnique({ where: { id: str(fd, "id") }, include: { member: { include: { guardian: true } }, schoolClass: true } });
  if (!w) return { error: "見つかりません" };
  const to = lineTo(w.member);
  if (!to) return { error: "この会員はLINEとつながっていません。電話などでご連絡ください" };
  const s = await db.setting.findUnique({ where: { id: 1 } });
  const c = w.schoolClass;
  const ok = await pushLine(
    to,
    `【${s?.facilityName ?? BRAND}】${callName(w.member)}、キャンセル待ちをされていたクラスに空きが出ました。\n\n${WEEKDAYS[c.weekday]}曜 ${c.startTime}〜\n${c.name}\n\n入られる場合は、このトークで「入ります」とお返事ください。数日お返事がない場合は、次の方にご案内することがあります。`,
    { staffId: me.id },
  );
  if (!ok) return { error: "LINEを送れませんでした" };
  await db.classWaitlist.update({ where: { id: w.id }, data: { notifiedAt: new Date() } });
  await audit(me.id, "waitlist.notify", w.id);
  refresh();
  return { ok: "LINEでお知らせしました" };
}

/** キャンセル待ちから在籍に登録 */
export async function enrollWait(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const w = await db.classWaitlist.findUnique({ where: { id: str(fd, "id") }, include: { schoolClass: true, member: true } });
  if (!w) return { error: "見つかりません" };
  const start = str(fd, "startDate") || todayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return { error: "開始日を正しく入力してください" };
  const startDate = fromJst(start);
  if ((await enrolledCount(w.classId, startDate)) >= w.schoolClass.capacity && fd.get("over") !== "on") return { error: `定員（${w.schoolClass.capacity}名）に達しています。定員を超えて入れる場合は「定員を超えても入れる」にチェック` };
  await db.$transaction([
    db.enrollment.create({ data: { memberId: w.memberId, classId: w.classId, startDate } }),
    db.classWaitlist.delete({ where: { id: w.id } }),
  ]);
  await syncClassReservations(w.classId, w.memberId);
  await audit(me.id, "waitlist.enroll", w.id, `${w.schoolClass.name} ${start}〜`);
  refresh();
  return { ok: `${w.member.lastName} ${w.member.firstName}さんを「${w.schoolClass.name}」に登録しました` };
}

export async function removeWait(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  await db.classWaitlist.delete({ where: { id: str(fd, "id") } }).catch(() => null);
  await audit(me.id, "waitlist.remove", str(fd, "id"));
  refresh();
  return { ok: "キャンセル待ちから外しました" };
}
