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
    // ボタンはテストの成否に関係なく作る（テストはサーバーの起動待ちで時間切れになることがある）
    const menu = await setupRichMenu(k.token);
    if (!t?.success) {
      const why = t?.reason === "REQUEST_TIMEOUT" ? "時間切れになりました。起動直後はよく起きるので、少しおいて「接続テスト」をもう一度押してください" : `失敗しました（${t?.statusCode ?? ""} ${t?.reason ?? ""}）。チャネルシークレットが Messaging API チャネルのものか確かめてください`;
      return { ok: false, text: `「${bot.displayName}」につながり、受け取り先も登録しましたが、テストの受信が${why}。${menu}` };
    }
    return { ok: true, text: `公式アカウント「${bot.displayName}」とつながりました。${menu}` };
  } catch {
    return { ok: false, text: "LINEに接続できませんでした。少し時間をおいて「接続テスト」を押してください" };
  }
}

const MENU_NAME = "48Kスクールメニュー v1";

/** トーク画面の下のボタン（欠席連絡・振替予約・予定確認・体験申込）を作って、全員に表示する。作成済みなら何もしない */
async function setupRichMenu(token: string): Promise<string> {
  const auth = { Authorization: `Bearer ${token}` };
  try {
    const list = await fetch("https://api.line.me/v2/bot/richmenu/list", { headers: auth });
    const menus = list.ok ? ((await list.json()) as { richmenus: { richMenuId: string; name: string }[] }).richmenus : [];
    const def = await fetch("https://api.line.me/v2/bot/user/all/richmenu", { headers: auth });
    const defId = def.ok ? ((await def.json()) as { richMenuId?: string }).richMenuId : undefined;
    const mine = menus.find((m) => m.name === MENU_NAME);
    if (mine && defId === mine.richMenuId) return "トーク画面の下のボタンも表示済みです。";
    if (defId && !mine) return "（トーク画面の下のボタンは、すでにLINE側で別のものが設定されているので、そのままにしました）";
    // 前回、画像の登録に失敗して残ったメニューは消して作り直す
    if (mine) await fetch(`https://api.line.me/v2/bot/richmenu/${mine.richMenuId}`, { method: "DELETE", headers: auth });
    let id: string | undefined;
    {
      const W = 2500, H = 843, w = W / 4;
      const area = (i: number, text: string) => ({ bounds: { x: Math.round(i * w), y: 0, width: Math.round(w), height: H }, action: { type: "message", text } });
      const created = await fetch("https://api.line.me/v2/bot/richmenu", {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ size: { width: W, height: H }, selected: true, name: MENU_NAME, chatBarText: "メニュー", areas: [area(0, "欠席連絡"), area(1, "振替予約"), area(2, "予定確認"), area(3, "体験")] }),
      });
      if (!created.ok) return "（トーク画面の下のボタンは作れませんでした）";
      id = ((await created.json()) as { richMenuId: string }).richMenuId;
      const drop = () => fetch(`https://api.line.me/v2/bot/richmenu/${id}`, { method: "DELETE", headers: auth });
      const img = await fetch(`${appUrl()}/line/richmenu.png`, { redirect: "manual" });
      if (!img.ok || !(img.headers.get("content-type") ?? "").startsWith("image/png")) {
        await drop();
        return "（ボタンの画像を読み込めませんでした）";
      }
      const up = await fetch(`https://api-data.line.me/v2/bot/richmenu/${id}/content`, { method: "POST", headers: { ...auth, "Content-Type": "image/png" }, body: await img.arrayBuffer() });
      if (!up.ok) {
        await drop();
        return "（ボタンの画像を登録できませんでした）";
      }
    }
    const set = await fetch(`https://api.line.me/v2/bot/user/all/richmenu/${id}`, { method: "POST", headers: auth });
    return set.ok ? "トーク画面の下に「欠席連絡・振替予約・予定確認・体験申込」のボタンも出しました。" : "（ボタンを表示できませんでした）";
  } catch {
    return "（トーク画面の下のボタンは作れませんでした）";
  }
}
