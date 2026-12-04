import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { db } from "./db";
import { sendMail } from "./mail";
import { appUrl } from "./url";
import { fmtDateTime } from "./format";

type Msg = { subject: string; body: string };

/** LINE Messaging API でプッシュ送信（LINE_CHANNEL_ACCESS_TOKEN 未設定なら何もしない） */
export async function pushLine(to: string, text: string) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return false;
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ to, messages: [{ type: "text", text: text.slice(0, 4900) }] }),
  });
  if (!res.ok) throw new Error(`LINE ${res.status}: ${await res.text()}`);
  return true;
}

export async function replyLine(replyToken: string, text: string) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return;
  await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ replyToken, messages: [{ type: "text", text }] }),
  });
}

export function verifyLineSignature(body: string, signature: string | null) {
  const secret = process.env.LINE_CHANNEL_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(signature, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** 会員へ通知（メール・LINEの設定に従う）。失敗しても例外は投げずログに残す */
export async function notifyMember(memberId: string, msg: Msg) {
  const m = await db.member.findUnique({ where: { id: memberId } });
  if (!m) return;
  const setting = await db.setting.findUnique({ where: { id: 1 } });
  const facility = setting?.facilityName ?? "PICKLELAND";
  const footer = `\n\n――――\n${facility}\n${appUrl()}/my`;
  const jobs: Promise<unknown>[] = [];
  if (m.email && m.notifyEmail) {
    jobs.push(
      sendMail(m.email, `【${facility}】${msg.subject}`, `${m.lastName} ${m.firstName} 様\n\n${msg.body}${footer}`)
        .then(() => log(m.id, "EMAIL", m.email!, msg.subject, "SENT"))
        .catch((e) => log(m.id, "EMAIL", m.email!, msg.subject, "FAILED", String(e))),
    );
  }
  if (m.lineUserId && m.notifyLine) {
    jobs.push(
      pushLine(m.lineUserId, `【${msg.subject}】\n${msg.body}${footer}`)
        .then((sent) => log(m.id, "LINE", m.lineUserId!, msg.subject, sent ? "SENT" : "SKIPPED"))
        .catch((e) => log(m.id, "LINE", m.lineUserId!, msg.subject, "FAILED", String(e))),
    );
  }
  await Promise.all(jobs);
}

function log(memberId: string, channel: "EMAIL" | "LINE", to: string, subject: string, status: string, error?: string) {
  return db.notificationLog.create({ data: { memberId, channel, to, subject, status, error: error?.slice(0, 500) } });
}

export async function reservationMessage(reservationId: string, kind: "booked" | "canceled" | "reminder" | "slotCanceled"): Promise<Msg | null> {
  const r = await db.reservation.findUnique({ where: { id: reservationId }, include: { slot: { include: { court: true } } } });
  if (!r) return null;
  const when = `${fmtDateTime(r.slot.startsAt)}〜（${r.slot.court.name}）`;
  const detail = `内容: ${r.slot.title}\n日時: ${when}`;
  switch (kind) {
    case "booked":
      return { subject: "ご予約を承りました", body: `以下の内容でご予約を承りました。\n\n${detail}${r.payStatus === "UNPAID" ? `\nお支払い: ¥${r.amountDue.toLocaleString()}（未払い・マイページまたは当日受付でお支払いください）` : ""}` };
    case "canceled":
      return { subject: "ご予約をキャンセルしました", body: `以下のご予約をキャンセルしました。\n\n${detail}` };
    case "reminder":
      return { subject: "明日のご予約のお知らせ", body: `明日のご予約のお知らせです。お気をつけてお越しください。\n\n${detail}` };
    case "slotCanceled":
      return { subject: "開催中止のお知らせ", body: `誠に申し訳ございませんが、以下の枠は中止となりました。ご予約はキャンセル扱いとなり、チケットは返却済みです。\n\n${detail}` };
  }
}

export async function notifyReservation(reservationId: string, kind: Parameters<typeof reservationMessage>[1]) {
  const msg = await reservationMessage(reservationId, kind);
  const r = await db.reservation.findUnique({ where: { id: reservationId }, select: { memberId: true } });
  if (msg && r) await notifyMember(r.memberId, msg);
}
