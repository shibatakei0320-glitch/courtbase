"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { str, type ActionState } from "@/lib/action";
import { lineKeys } from "@/lib/line-config";
import { appUrl } from "@/lib/url";

const clean = (v: string) => v.replace(/\s/g, "");

/** LINE連携の合鍵を保存。空欄は今の値のまま。保存後、Webhook の受け取り先をLINEに登録して接続を確かめる */
export async function saveLine(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff(["OWNER"]);
  const data: Record<string, string | null> = {};
  for (const [field, key] of [["token", "lineMessagingToken"], ["secret", "lineMessagingSecret"], ["loginId", "lineLoginChannelId"], ["loginSecret", "lineLoginSecret"]] as const) {
    if (fd.get(`clear_${field}`) === "on") data[key] = null;
    else if (clean(str(fd, field))) data[key] = clean(str(fd, field));
  }
  if (data.lineLoginChannelId && !/^\d{6,12}$/.test(data.lineLoginChannelId)) return { error: "LINEログインのチャネルIDは数字です（10桁ほど）" };
  if (data.lineMessagingSecret && !/^[0-9a-f]{32}$/i.test(data.lineMessagingSecret)) return { error: "チャネルシークレットは32文字の英数字です。Messaging API チャネルの「チャネル基本設定」にある値を貼ってください" };
  if (data.lineLoginSecret && !/^[0-9a-f]{32}$/i.test(data.lineLoginSecret)) return { error: "LINEログインのチャネルシークレットは32文字の英数字です" };
  await db.setting.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  await audit(me.id, "settings.line", undefined, Object.keys(data).join(","));
  revalidatePath("/settings");
  revalidatePath("/inbox");
  const check = await checkLine();
  return check.ok ? { ok: `保存しました。${check.text}` } : { error: `保存しました。ただし：${check.text}` };
}

export async function testLine(): Promise<ActionState> {
  await requireStaff(["OWNER"]);
  const check = await checkLine();
  return check.ok ? { ok: check.text } : { error: check.text };
}

/** 公式アカウントにつながるか確かめ、Webhook の受け取り先を登録してテストする */
async function checkLine(): Promise<{ ok: boolean; text: string }> {
  const k = await lineKeys();
  if (!k.token) return { ok: false, text: "チャネルアクセストークンがまだ入っていません" };
  const auth = { Authorization: `Bearer ${k.token}` };
  try {
    const info = await fetch("https://api.line.me/v2/bot/info", { headers: auth });
    if (!info.ok) return { ok: false, text: "チャネルアクセストークンが正しくないようです（LINE Developers の「Messaging API設定」の一番下にある長期のトークンを、もう一度コピーして貼ってください）" };
    const bot = (await info.json()) as { displayName?: string };
    const endpoint = `${appUrl()}/api/line/webhook`;
    const put = await fetch("https://api.line.me/v2/bot/channel/webhook/endpoint", { method: "PUT", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ endpoint }) });
    if (!put.ok) return { ok: false, text: `「${bot.displayName}」につながりましたが、Webhook の受け取り先（${endpoint}）を登録できませんでした` };
    if (!k.secret) return { ok: false, text: `「${bot.displayName}」につながりました。あとはチャネルシークレットを入れてください（入れるまで、LINEからのメッセージを受け取れません）` };
    const test = await fetch("https://api.line.me/v2/bot/channel/webhook/test", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ endpoint }) });
    const t = test.ok ? ((await test.json()) as { success?: boolean; statusCode?: number; reason?: string }) : null;
    if (!t?.success) return { ok: false, text: `「${bot.displayName}」につながり、受け取り先も登録しましたが、テストの受信に失敗しました（${t?.statusCode ?? ""} ${t?.reason ?? ""}）。チャネルシークレットが Messaging API チャネルのものか確かめてください` };
    return { ok: true, text: `公式アカウント「${bot.displayName}」とつながりました。受け取り先も登録済みです。LINE Developers で「Webhookの利用」がオンになっているか確認してください` };
  } catch {
    return { ok: false, text: "LINEに接続できませんでした。少し時間をおいて「接続テスト」を押してください" };
  }
}
