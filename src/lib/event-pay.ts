import "server-only";
import { SCHOOL } from "./brand";
import { db } from "./db";
import { stripeConfigured } from "./stripe";

/** 有料のイベントを「当日受付で現金払い」で申し込めるか（スクールで、オンライン決済を使っていないとき） */
export async function payOnSite() {
  if (!SCHOOL || stripeConfigured()) return false;
  const s = await db.setting.findUnique({ where: { id: 1 }, select: { eventPayOnSite: true } });
  return s?.eventPayOnSite ?? true;
}
