import "server-only";
import { db } from "./db";

export class BookingError extends Error {}

/**
 * 予約作成。スロット行をロックして定員超過・二重予約を防ぐ。
 * 支払い: 月額会員=無料 / チケット充足=チケット消費 / それ以外で有料枠=未払い(当日 or オンライン決済)
 */
export async function book(slotId: string, memberId: string, source: "STAFF" | "MEMBER" = "STAFF") {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Slot" WHERE id = ${slotId} FOR UPDATE`;
    const slot = await tx.slot.findUnique({ where: { id: slotId } });
    if (!slot) throw new BookingError("枠が見つかりません");
    if (slot.status !== "OPEN") throw new BookingError("この枠は中止されています");
    if (source === "MEMBER") {
      if (slot.startsAt <= new Date()) throw new BookingError("開始時刻を過ぎた枠は予約できません");
      const setting = await tx.setting.findUnique({ where: { id: 1 } });
      const limit = Date.now() + (setting?.bookingDaysAhead ?? 30) * 86400_000;
      if (slot.startsAt.getTime() > limit) throw new BookingError("まだ予約受付前の枠です");
    }
    const member = await tx.member.findUnique({ where: { id: memberId }, include: { plan: true } });
    if (!member) throw new BookingError("会員が見つかりません");
    if (member.status !== "ACTIVE") throw new BookingError("有効な会員ではありません（休会・退会中）");
    const dup = await tx.reservation.findFirst({ where: { slotId, memberId, status: { in: ["RESERVED", "ATTENDED"] } } });
    if (dup) throw new BookingError("既に予約済みです");
    const count = await tx.reservation.count({ where: { slotId, status: { in: ["RESERVED", "ATTENDED"] } } });
    if (count >= slot.capacity) throw new BookingError("定員に達しています");

    let ticketsUsed = 0;
    let payStatus: "NONE" | "UNPAID" = "NONE";
    let amountDue = 0;
    const monthly = member.plan?.kind === "MONTHLY" && (!member.subscriptionStatus || ["active", "trialing"].includes(member.subscriptionStatus));
    if (!monthly) {
      if (slot.ticketCost > 0 && member.tickets >= slot.ticketCost) ticketsUsed = slot.ticketCost;
      else if (slot.price > 0) {
        payStatus = "UNPAID";
        amountDue = slot.price;
      }
    }
    if (ticketsUsed > 0) await tx.member.update({ where: { id: memberId }, data: { tickets: { decrement: ticketsUsed } } });
    return tx.reservation.create({ data: { slotId, memberId, ticketsUsed, payStatus, amountDue, source } });
  });
}

/** 予約キャンセル。期限内(またはforceRefund)ならチケットを返却。オンライン支払済みは「要返金」に */
export async function cancelReservation(id: string, forceRefund = false, byMember = false) {
  return db.$transaction(async (tx) => {
    const r = await tx.reservation.findUnique({ where: { id }, include: { slot: true } });
    if (!r || r.status === "CANCELED") throw new BookingError("キャンセルできる予約がありません");
    const setting = await tx.setting.findUnique({ where: { id: 1 } });
    const deadline = r.slot.startsAt.getTime() - (setting?.cancelDeadlineHours ?? 24) * 3600_000;
    const inTime = Date.now() <= deadline;
    if (byMember && !inTime) throw new BookingError(`キャンセル期限（開始${setting?.cancelDeadlineHours ?? 24}時間前）を過ぎています。施設へご連絡ください`);
    const refund = r.ticketsUsed > 0 && (forceRefund || inTime || r.slot.status === "CANCELED");
    if (refund) await tx.member.update({ where: { id: r.memberId }, data: { tickets: { increment: r.ticketsUsed } } });
    const payStatus = r.payStatus === "PAID" ? "REFUND_PENDING" : r.payStatus === "UNPAID" ? "NONE" : r.payStatus;
    await tx.reservation.update({ where: { id }, data: { status: "CANCELED", canceledAt: new Date(), payStatus } });
    return { refunded: refund ? r.ticketsUsed : 0, refundPending: payStatus === "REFUND_PENDING" };
  });
}
