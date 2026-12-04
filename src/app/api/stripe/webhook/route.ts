import type Stripe from "stripe";
import { db } from "@/lib/db";
import { stripe } from "@/lib/stripe";
import { notifyMember } from "@/lib/notify";
import { yen } from "@/lib/format";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("webhook not configured", { status: 503 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return new Response("invalid signature", { status: 400 });
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object;
      if (s.payment_status !== "paid" || s.mode !== "payment") break; // サブスクは invoice.paid で計上
      await handleOneTime(s);
      break;
    }
    case "invoice.paid": {
      await handleInvoice(event.data.object);
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      await syncSubscription(event.data.object);
      break;
    }
  }
  return Response.json({ received: true });
}

async function handleOneTime(s: Stripe.Checkout.Session) {
  const md = s.metadata ?? {};
  const memberId = md.memberId;
  if (!memberId || (await db.payment.findUnique({ where: { externalId: s.id } }))) return; // 冪等
  const amount = s.amount_total ?? 0;
  if (md.kind === "reservation" && md.reservationId) {
    const r = await db.reservation.findUnique({ where: { id: md.reservationId }, include: { slot: true } });
    await db.$transaction([
      db.payment.create({ data: { memberId, amount, method: "ONLINE", description: `予約: ${r?.slot.title ?? ""}`, externalId: s.id } }),
      db.reservation.update({ where: { id: md.reservationId }, data: { payStatus: r?.status === "CANCELED" ? "REFUND_PENDING" : "PAID" } }),
    ]);
    await notifyMember(memberId, { subject: "お支払いを受け付けました", body: `${r?.slot.title ?? "ご予約"} の参加費 ${yen(amount)} のお支払いを受け付けました。` });
  } else if (md.kind === "ticket" && md.planId) {
    const plan = await db.plan.findUnique({ where: { id: md.planId } });
    const n = plan?.ticketCount ?? 0;
    await db.$transaction([
      db.payment.create({ data: { memberId, planId: md.planId, amount, method: "ONLINE", description: plan?.name ?? "回数券", externalId: s.id } }),
      db.member.update({ where: { id: memberId }, data: { tickets: { increment: n } } }),
    ]);
    await notifyMember(memberId, { subject: "回数券のご購入ありがとうございます", body: `${plan?.name ?? "回数券"}（${n}回分）をチケットに追加しました。` });
  }
}

async function handleInvoice(inv: Stripe.Invoice) {
  if (!inv.id || !inv.amount_paid || (await db.payment.findUnique({ where: { externalId: inv.id } }))) return;
  const customer = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
  const member = customer ? await db.member.findUnique({ where: { stripeCustomerId: customer }, include: { plan: true } }) : null;
  if (!member) return;
  const planId = inv.parent?.subscription_details?.metadata?.planId ?? member.planId;
  const plan = planId ? await db.plan.findUnique({ where: { id: planId } }) : null;
  await db.payment.create({ data: { memberId: member.id, planId: plan?.id, amount: inv.amount_paid, method: "ONLINE", description: `${plan?.name ?? "月額"}（月額自動課金）`, externalId: inv.id } });
}

async function syncSubscription(sub: Stripe.Subscription) {
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const member = await db.member.findUnique({ where: { stripeCustomerId: customer } });
  if (!member) return;
  const planId = sub.metadata?.planId;
  const ended = ["canceled", "incomplete_expired", "unpaid"].includes(sub.status);
  const periodEnd = sub.items.data[0]?.current_period_end;
  await db.member.update({
    where: { id: member.id },
    data: {
      stripeSubscriptionId: ended ? null : sub.id,
      subscriptionStatus: sub.status,
      currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
      // 有効化で月額プランを設定、終了でプラン解除
      ...(ended ? (member.stripeSubscriptionId === sub.id ? { planId: null } : {}) : planId ? { planId } : {}),
    },
  });
}
