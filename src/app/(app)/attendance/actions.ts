"use server";
import { revalidatePath } from "next/cache";
import type { ReservationStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { str, type ActionState } from "@/lib/action";
import { BRAND } from "@/lib/brand";
import { lineTo } from "@/lib/family";
import { fmtTime, fmtWeekday } from "@/lib/format";
import { pushLine } from "@/lib/line-message";
import { cancelLesson } from "@/lib/school";
import { appUrl } from "@/lib/url";

/** 出欠をつける（出席・無断欠席・予定に戻す）。欠席連絡・振替の取消は回の画面から */
export async function mark(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const status = str(fd, "status") as ReservationStatus;
  if (!["ATTENDED", "NO_SHOW", "RESERVED"].includes(status)) return { error: "不正な操作です" };
  const r = await db.reservation.findUnique({ where: { id: str(fd, "id") } });
  if (!r || r.status === "CANCELED") return { error: "出欠をつけられません" };
  await db.reservation.update({ where: { id: r.id }, data: { status } });
  await audit(me.id, "attendance.mark", r.id, status);
  revalidatePath("/attendance");
  return { ok: "記録しました" };
}

/** 予定のままの人をまとめて出席にする */
export async function markAll(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const slotId = str(fd, "slotId");
  const { count } = await db.reservation.updateMany({ where: { slotId, status: "RESERVED" }, data: { status: "ATTENDED" } });
  await audit(me.id, "attendance.mark_all", slotId, `${count}名`);
  revalidatePath("/attendance");
  return { ok: `${count}名を出席にしました` };
}

/** 雨天・荒天中止：選んだ回をまとめて休講にし（在籍者には振替が付く）、参加予定だった人にLINEで一斉にお知らせ */
export async function rainCancel(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const ids = fd.getAll("slotId").map(String).filter(Boolean);
  if (!ids.length) return { error: "中止するレッスンを選んでください" };
  const message = str(fd, "message").slice(0, 1000) || "本日は天候不良のため、レッスンを中止します。";
  const slots = await db.slot.findMany({
    where: { id: { in: ids }, status: "OPEN", classId: { not: null } },
    include: { reservations: { where: { status: "RESERVED" }, include: { member: { include: { guardian: true } } } } },
    orderBy: { startsAt: "asc" },
  });
  if (!slots.length) return { error: "中止できるレッスンがありません（すでに休講になっています）" };

  // お知らせ先（LINEのあて先ごとにまとめる。保護者には子どもの分をまとめて）
  const targets = new Map<string, string[]>();
  const noLine = new Set<string>();
  for (const s of slots) {
    for (const r of s.reservations) {
      const to = lineTo(r.member);
      const line = `${r.member.guardianId ? `${r.member.firstName}さん　` : ""}${fmtTime(s.startsAt)}〜 ${s.title}${r.kind === "MAKEUP" ? "（振替）" : r.kind === "FREE" ? "（フリー）" : ""}`;
      if (to) targets.set(to, [...(targets.get(to) ?? []), line]);
      else noLine.add(`${r.member.lastName} ${r.member.firstName}`);
    }
  }
  let credited = 0;
  for (const s of slots) credited += (await cancelLesson(s.id, me.id)).credited;

  const setting = await db.setting.findUnique({ where: { id: 1 } });
  const name = setting?.facilityName ?? BRAND;
  const day = fmtWeekday(slots[0].startsAt);
  let sent = 0;
  for (const [to, lines] of targets) {
    const ok = await pushLine(
      to,
      `【${name}】${message}\n\n中止になるレッスン（${day}）\n${lines.join("\n")}\n\n振替が1回分付いています（振替・フリーで予約していた方は、その回数が戻っています）。「振替予約」から空いている回を選べます。\n${appUrl()}/my/school/makeup`,
      { staffId: me.id },
    );
    if (ok) sent++;
  }
  await audit(me.id, "lesson.rain_cancel", undefined, `${day} ${slots.length}回 振替${credited} LINE${sent}`);
  revalidatePath("/attendance");
  revalidatePath("/classes", "layout");
  const rest = noLine.size ? `。LINEがつながっていない方（${[...noLine].join("、")}）には電話などでご連絡ください` : "";
  return { ok: `${slots.length}回を中止にしました（振替 ${credited}名分・LINEでお知らせ ${sent}件）${rest}` };
}
