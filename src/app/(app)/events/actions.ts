"use server";
import { revalidatePath } from "next/cache";
import type { PaymentMethod } from "@prisma/client";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { int, str, type ActionState } from "@/lib/action";

const METHODS: PaymentMethod[] = ["CASH", "TRANSFER", "CARD", "OTHER"];

/** 参加費を受け取った（当日受付・振込など） */
export async function collectFee(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const r = await db.reservation.findUnique({ where: { id: str(fd, "id") }, include: { slot: true, category: true } });
  if (!r) return { error: "申込みが見つかりません" };
  if (await db.payment.findUnique({ where: { reservationId: r.id } })) return { error: "すでに受け取り済みです" };
  const amount = int(fd, "amount");
  if (amount <= 0) return { error: "金額を入力してください" };
  const method = (METHODS.includes(str(fd, "method") as PaymentMethod) ? str(fd, "method") : "CASH") as PaymentMethod;
  await db.payment.create({
    data: { memberId: r.memberId, amount, method, description: `${r.slot.title}${r.category ? ` ${r.category.name}` : ""} 参加費`, reservationId: r.id, staffId: me.id },
  });
  await audit(me.id, "event.collect", r.id, String(amount));
  revalidatePath("/events");
  return { ok: "受け取りました" };
}

export async function undoFee(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const p = await db.payment.findUnique({ where: { reservationId: str(fd, "id") } });
  if (!p) return { error: "受け取りの記録がありません" };
  if (p.stripePaymentIntentId) return { error: "オンライン決済の入金は取り消せません（返金は予約の画面から）" };
  await db.payment.delete({ where: { id: p.id } });
  await audit(me.id, "event.collect_undo", p.reservationId ?? undefined);
  revalidatePath("/events");
  return { ok: "受け取りを取り消しました" };
}

/** 当日の出欠 */
export async function markEvent(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const r = await db.reservation.findUnique({ where: { id: str(fd, "id") } });
  if (!r || r.status === "CANCELED") return { error: "出欠をつけられません" };
  const status = r.status === "ATTENDED" ? "RESERVED" : "ATTENDED";
  await db.reservation.update({ where: { id: r.id }, data: { status } });
  await audit(me.id, "event.attend", r.id, status);
  revalidatePath("/events");
  return { ok: status === "ATTENDED" ? "参加にしました" : "戻しました" };
}
