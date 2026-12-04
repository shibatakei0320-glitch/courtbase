import { db } from "@/lib/db";
import { replyLine, verifyLineSignature } from "@/lib/notify";
import { consumeMemberToken } from "@/lib/member-auth";

export const runtime = "nodejs";

type LineEvent = { type: string; replyToken?: string; source?: { userId?: string }; message?: { type: string; text?: string } };

export async function POST(req: Request) {
  const body = await req.text();
  if (!verifyLineSignature(body, req.headers.get("x-line-signature"))) return new Response("invalid signature", { status: 401 });
  const { events = [] } = JSON.parse(body) as { events?: LineEvent[] };
  for (const ev of events) {
    const userId = ev.source?.userId;
    if (!userId || !ev.replyToken) continue;
    if (ev.type === "follow") {
      await replyLine(ev.replyToken, "友だち追加ありがとうございます！\nマイページの「LINE連携」で表示される6桁のコードを送信すると、予約のお知らせがLINEに届くようになります。");
      continue;
    }
    if (ev.type !== "message" || ev.message?.type !== "text") continue;
    const code = ev.message.text?.replace(/\s/g, "").match(/^\d{6}$/)?.[0];
    if (!code) continue;
    const memberId = await consumeMemberToken(code, "LINE_LINK");
    if (!memberId) {
      await replyLine(ev.replyToken, "コードが正しくないか、有効期限が切れています。マイページで新しいコードを表示してください。");
      continue;
    }
    await db.member.updateMany({ where: { lineUserId: userId }, data: { lineUserId: null } });
    const m = await db.member.update({ where: { id: memberId }, data: { lineUserId: userId, notifyLine: true } });
    await replyLine(ev.replyToken, `${m.lastName} ${m.firstName} 様、LINE連携が完了しました。予約やリマインドをこちらでお知らせします。`);
  }
  return Response.json({ ok: true });
}
