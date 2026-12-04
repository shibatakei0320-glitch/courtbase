import { db } from "@/lib/db";
import { notifyReservation } from "@/lib/notify";
import { addDays, fromJst, jstDateKey } from "@/lib/format";

export const runtime = "nodejs";
export const maxDuration = 60;

/** 翌日の予約者へリマインド（Vercel Cron から毎日呼び出し） */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("unauthorized", { status: 401 });
  const tomorrow = addDays(jstDateKey(new Date()), 1);
  const list = await db.reservation.findMany({
    where: { status: "RESERVED", remindedAt: null, slot: { status: "OPEN", startsAt: { gte: fromJst(tomorrow), lt: fromJst(addDays(tomorrow, 1)) } } },
    select: { id: true },
  });
  for (const r of list) {
    await notifyReservation(r.id, "reminder");
    await db.reservation.update({ where: { id: r.id }, data: { remindedAt: new Date() } });
  }
  return Response.json({ sent: list.length });
}
