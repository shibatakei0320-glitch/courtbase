"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { TrialStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { optStr, str, type ActionState } from "@/lib/action";
import { fromJst } from "@/lib/format";
import { pushLine } from "@/lib/line-message";
import { BRAND } from "@/lib/brand";
import { trialFields, trialWhen } from "@/lib/trial";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES: TrialStatus[] = ["REQUESTED", "SCHEDULED", "DONE", "JOINED", "DECLINED", "CANCELED"];

export async function createTrial(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const f = trialFields(fd);
  if (!f.lastName || !f.firstName) return { error: "お名前（姓・名）を入力してください" };
  const t = await db.trial.create({ data: { ...f, note: optStr(fd, "note") } });
  await audit(me.id, "trial.create", t.id, `${f.lastName} ${f.firstName}`);
  revalidatePath("/trials");
  return { ok: `${f.lastName} ${f.firstName}さんの体験の申込みを登録しました` };
}

/** 状態・体験するクラス・日時・メモを更新。日程を決めたらLINEで連絡もできる */
export async function updateTrial(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const t = await db.trial.findUnique({ where: { id: str(fd, "id") } });
  if (!t) return { error: "申込みが見つかりません" };
  const status = str(fd, "status") as TrialStatus;
  if (!STATUSES.includes(status)) return { error: "状態を選んでください" };
  const date = str(fd, "date");
  const time = str(fd, "time");
  if (date && !DATE.test(date)) return { error: "日付を正しく入力してください" };
  const scheduledAt = date ? fromJst(date, /^\d{2}:\d{2}$/.test(time) ? time : "00:00") : null;
  const classId = optStr(fd, "classId");
  const nextStatus = status === "REQUESTED" && scheduledAt ? "SCHEDULED" : status;
  const u = await db.trial.update({
    where: { id: t.id },
    data: { status: nextStatus, classId, scheduledAt, note: optStr(fd, "note") },
    include: { schoolClass: { include: { court: true } } },
  });
  let sent = "";
  if (fd.get("notify") === "on") {
    if (!u.lineUserId) return { error: "保存しました。ただしこの方はLINEとつながっていないため、お知らせは送れません（電話などでご連絡ください）" };
    if (!u.scheduledAt) return { error: "保存しました。お知らせするには体験の日付を入れてください" };
    const s = await db.setting.findUnique({ where: { id: 1 } });
    const ok = await pushLine(
      u.lineUserId,
      `【${s?.facilityName ?? BRAND}】体験レッスンの日程が決まりました。\n\n${trialWhen(u.scheduledAt)}\n${u.schoolClass ? `${u.schoolClass.name}\n場所：${u.schoolClass.court.name}\n` : ""}\n動きやすい服装・運動靴・飲み物をお持ちください（ラケットはお貸しします）。\nご都合が悪くなったら、このトークでお知らせください。`,
      { staffId: me.id },
    );
    sent = ok ? "・LINEで日程をお知らせしました" : "・LINEのお知らせは送れませんでした";
  }
  await audit(me.id, "trial.update", t.id, `${nextStatus}${scheduledAt ? ` ${date} ${time}` : ""}`);
  revalidatePath("/trials");
  return { ok: `保存しました${sent}` };
}

/** 入会：体験の情報から会員を登録して、会員ページ（在籍の登録）へ */
export async function joinTrial(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const t = await db.trial.findUnique({ where: { id: str(fd, "id") } });
  if (!t) return { error: "申込みが見つかりません" };
  let memberId = t.memberId;
  if (!memberId) {
    const [lineTaken, emailTaken] = await Promise.all([
      t.lineUserId ? db.member.findUnique({ where: { lineUserId: t.lineUserId } }) : null,
      t.email ? db.member.findUnique({ where: { email: t.email } }) : null,
    ]);
    const m = await db.member.create({
      data: {
        lastName: t.lastName,
        firstName: t.firstName,
        lastKana: t.lastKana,
        firstKana: t.firstKana,
        birthDate: t.birthDate,
        phone: t.phone,
        email: emailTaken ? null : t.email,
        lineUserId: lineTaken ? null : t.lineUserId,
        note: ["体験レッスンから入会", t.guardianName ? `保護者：${t.guardianName}` : "", t.experience ? `経験：${t.experience}` : ""].filter(Boolean).join("／"),
      },
    });
    memberId = m.id;
  }
  await db.trial.update({ where: { id: t.id }, data: { status: "JOINED", memberId } });
  await audit(me.id, "trial.join", t.id, memberId);
  revalidatePath("/trials");
  redirect(`/members/${memberId}?joined=1#enrollments`);
}

export async function deleteTrial(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  await db.trial.delete({ where: { id: str(fd, "id") } }).catch(() => null);
  await audit(me.id, "trial.delete", str(fd, "id"));
  revalidatePath("/trials");
  return { ok: "削除しました" };
}
