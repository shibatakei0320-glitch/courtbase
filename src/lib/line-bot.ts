import "server-only";
import { db } from "./db";
import { BookingError } from "./booking";
import { recordLine, replyMessages, type LineMsg } from "./line-message";
import { appUrl } from "./url";
import { familyOf } from "./family";
import { expiryText, fmtTime, jstDateKey } from "./format";
import { WEEKDAYS, absentableLessons, availableCredits, bookMakeup, makeupCandidates, memberReportAbsence } from "./school";

/*
 * LINE公式アカウントの自動応答
 *
 * 会員はトーク画面のボタン（クイックリプライ／リッチメニュー）から
 *   欠席連絡 → 回を選ぶ → 確認 → 受付（振替が付く）
 *   振替予約 → 回を選ぶ → 確認 → 予約
 *   予定確認 → これからのレッスンと使える振替
 * ができる。それ以外のメッセージは受信箱に「要対応」として届き、スタッフが管理画面から返信する。
 *
 * リッチメニューは LINE Official Account Manager で作り、各ボタンのアクションを「テキスト」にして
 * 「欠席連絡」「振替予約」「予定確認」「メニュー」を送るように設定する。
 */

export const KEYWORDS: Record<string, string> = {
  欠席連絡: "absent_menu",
  欠席: "absent_menu",
  振替予約: "makeup_menu",
  振替: "makeup_menu",
  振り替え: "makeup_menu",
  予定確認: "schedule",
  予定: "schedule",
  メニュー: "menu",
};

type Event = {
  type: string;
  replyToken?: string;
  source?: { type: string; userId?: string };
  message?: { id: string; type: string; text?: string; packageId?: string; stickerId?: string; fileName?: string };
  postback?: { data: string };
  webhookEventId?: string;
};

const md = (d: Date) => {
  const [, m, day] = jstDateKey(d).split("-").map(Number);
  return `${m}/${day}(${WEEKDAYS[new Date(d.getTime() + 9 * 3600_000).getUTCDay()]})`;
};
const label = (s: string) => (s.length > 20 ? s.slice(0, 19) + "…" : s);

function pb(lbl: string, data: Record<string, string>, displayText?: string) {
  return { type: "action", action: { type: "postback", label: label(lbl), data: new URLSearchParams(data).toString(), displayText: displayText ?? lbl } };
}
const menuItems = () => [
  pb("欠席連絡", { a: "absent_menu" }),
  pb("振替予約", { a: "makeup_menu" }),
  pb("予定確認", { a: "schedule" }),
  { type: "action", action: { type: "uri", label: "マイページ", uri: `${appUrl()}/my/school` } },
];
const text = (t: string, quick: unknown[] = menuItems()): LineMsg => ({ type: "text", text: t.slice(0, 4900), ...(quick.length ? { quickReply: { items: quick.slice(0, 13) } } : {}) });
const confirm = (t: string, yes: Record<string, string>, yesLabel: string): LineMsg => ({
  type: "template",
  altText: t.slice(0, 390),
  template: {
    type: "confirm",
    text: t.slice(0, 240),
    actions: [
      { type: "postback", label: yesLabel, data: new URLSearchParams(yes).toString(), displayText: yesLabel },
      { type: "postback", label: "やめる", data: "a=menu", displayText: "やめる" },
    ],
  },
});

async function facilityName() {
  return (await db.setting.findUnique({ where: { id: 1 } }))?.facilityName ?? "スクール";
}

/** 会員とつながっていない友だちへの案内 */
async function linkPrompt() {
  return text(
    `会員情報とLINEがまだつながっていません。\n下のリンクから「LINEでログイン」すると、このトークで欠席連絡・振替予約ができるようになります。\n\n${appUrl()}/my/login\n\nご不明な点はこのままメッセージをお送りください。スタッフがお返事します。`,
    [],
  );
}

/** 1つの操作（postback の data、またはキーワード）に応答する。保護者は子どもの分も手続きできる */
export async function botAction(lineUserId: string, data: URLSearchParams): Promise<LineMsg[]> {
  const member = await db.member.findUnique({ where: { lineUserId } });
  if (!member) return [await linkPrompt()];
  const fam = (await familyOf(member)).filter((m) => m.status === "ACTIVE");
  if (!fam.length) return [text("現在、休会・退会の扱いになっています。スタッフにお問い合わせください。", [])];
  const famIds = fam.map((m) => m.id);
  const byId = new Map(fam.map((m) => [m.id, m]));
  const multi = fam.length > 1;
  const nameOf = (id: string) => (multi ? `${byId.get(id)?.firstName ?? ""} ` : "");
  const a = data.get("a");

  if (a === "absent_menu") {
    const list = (await Promise.all(fam.map((m) => absentableLessons(m.id, 12)))).flat().sort((x, y) => x.slot.startsAt.getTime() - y.slot.startsAt.getTime()).slice(0, 12);
    if (!list.length) return [text("欠席連絡できるレッスンはありません（在籍クラスの予定がないか、連絡の期限を過ぎています）。")];
    return [
      text(
        multi ? "お休みするレッスンを選んでください（お名前・日時）。" : "お休みするレッスンを選んでください。",
        list.map((r) => pb(`${nameOf(r.memberId)}${md(r.slot.startsAt)} ${fmtTime(r.slot.startsAt)}`, { a: "absent", r: r.id }, `${nameOf(r.memberId)}${md(r.slot.startsAt)} ${fmtTime(r.slot.startsAt)} を欠席`)),
      ),
    ];
  }
  if (a === "absent") {
    const r = await db.reservation.findFirst({ where: { id: data.get("r") ?? "", memberId: { in: famIds }, kind: "REGULAR", status: "RESERVED" }, include: { slot: true } });
    if (!r) return [text("この回は欠席連絡できません。")];
    const who = multi || byId.get(r.memberId)?.guardianId ? `${byId.get(r.memberId)?.firstName}さんの\n` : "";
    return [confirm(`${who}${md(r.slot.startsAt)} ${fmtTime(r.slot.startsAt)}〜\n${r.slot.title}\nを欠席しますか？`, { a: "absent_ok", r: r.id }, "欠席する")];
  }
  if (a === "absent_ok") {
    const own = await db.reservation.findFirst({ where: { id: data.get("r") ?? "", memberId: { in: famIds } } });
    if (!own) return [text("この回は欠席連絡できません。")];
    try {
      const { reservation: r, credit } = await memberReportAbsence(own.memberId, own.id);
      await db.auditLog.create({ data: { action: "absence.line", target: r.id } });
      return [
        text(
          `${multi ? `${byId.get(r.memberId)?.firstName}さんの` : ""}欠席を受け付けました。\n${md(r.slot.startsAt)} ${fmtTime(r.slot.startsAt)}〜 ${r.slot.title}\n\n振替が1回分付きました${credit ? `（${expiryText(credit.expiresAt, "")}まで）` : ""}。`,
          [pb("続けて振替を予約", { a: "makeup_menu", m: r.memberId }), ...menuItems().slice(0, 1), ...menuItems().slice(2)],
        ),
      ];
    } catch (e) {
      if (e instanceof BookingError) return [text(e.message)];
      throw e;
    }
  }
  if (a === "makeup_menu") {
    const withCredits = (await Promise.all(fam.map(async (m) => ({ m, credits: await availableCredits(m.id) })))).filter((x) => x.credits.length);
    if (!withCredits.length) return [text("使える振替がありません。レッスンを欠席連絡すると、振替が1回分付きます。")];
    const pick = withCredits.find((x) => x.m.id === data.get("m")) ?? (withCredits.length === 1 ? withCredits[0] : null);
    if (!pick) return [text("どなたの振替を予約しますか？", withCredits.map((x) => pb(`${x.m.firstName}さん（${x.credits.length}回）`, { a: "makeup_menu", m: x.m.id })))];
    const credit = pick.credits[0];
    const slots = (await makeupCandidates(pick.m.id, credit)).slice(0, 12);
    const head = `${multi ? `${pick.m.firstName}さんの` : ""}使える振替：${pick.credits.length}回（期限：${expiryText(credit.expiresAt, "")}）`;
    if (!slots.length) return [text(`${head}\n\nいま空きのある回はありません。空きが出ると、ここから選べるようになります。`)];
    return [
      text(
        `${head}\n\n振替する回を選んでください。\n一覧はマイページでも見られます：${appUrl()}/my/school/makeup?m=${pick.m.id}`,
        slots.map((s) => pb(`${md(s.startsAt)}${fmtTime(s.startsAt)} ${s.title}`, { a: "makeup", c: credit.id, s: s.id }, `${md(s.startsAt)} ${fmtTime(s.startsAt)} ${s.title} に振替`)),
      ),
    ];
  }
  if (a === "makeup") {
    const s = await db.slot.findUnique({ where: { id: data.get("s") ?? "" }, include: { court: true } });
    const credit = await db.makeupCredit.findFirst({ where: { id: data.get("c") ?? "", memberId: { in: famIds } } });
    if (!s || !credit) return [text("この回は見つかりません。")];
    const who = multi ? `${byId.get(credit.memberId)?.firstName}さんを\n` : "";
    return [confirm(`${who}${md(s.startsAt)} ${fmtTime(s.startsAt)}〜\n${s.title}（${s.court.name}）\nに振替しますか？`, { a: "makeup_ok", c: credit.id, s: s.id }, "振替する")];
  }
  if (a === "makeup_ok") {
    const credit = await db.makeupCredit.findFirst({ where: { id: data.get("c") ?? "", memberId: { in: famIds } } });
    if (!credit) return [text("使える振替がありません")];
    try {
      const r = await bookMakeup(credit.id, data.get("s") ?? "", credit.memberId);
      const s = await db.slot.findUniqueOrThrow({ where: { id: r.slotId }, include: { court: true } });
      await db.auditLog.create({ data: { action: "makeup.line_book", target: r.id } });
      return [text(`${multi ? `${byId.get(credit.memberId)?.firstName}さんの` : ""}振替の予約が確定しました。\n${md(s.startsAt)} ${fmtTime(s.startsAt)}〜 ${s.title}\n${s.court.name}\n\n取り消すときはマイページからどうぞ（振替は戻ります）。\n${appUrl()}/my/school?m=${credit.memberId}`)];
    } catch (e) {
      if (e instanceof BookingError) return [text(e.message, [pb("ほかの回を選ぶ", { a: "makeup_menu", m: credit.memberId }), ...menuItems()])];
      throw e;
    }
  }
  if (a === "schedule") {
    const now = new Date();
    const blocks: string[] = [];
    for (const m of fam) {
      const [lessons, credits] = await Promise.all([
        db.reservation.findMany({
          where: { memberId: m.id, status: "RESERVED", slot: { status: "OPEN", startsAt: { gt: now, lte: new Date(now.getTime() + 35 * 86400_000) } } },
          include: { slot: true },
          orderBy: { slot: { startsAt: "asc" } },
          take: 8,
        }),
        availableCredits(m.id),
      ]);
      if (multi && !lessons.length && !credits.length) continue;
      const lines = lessons.map((r) => `・${md(r.slot.startsAt)} ${fmtTime(r.slot.startsAt)} ${r.slot.title}${r.kind === "MAKEUP" ? "（振替）" : ""}`);
      blocks.push(`■ ${m.lastName} ${m.firstName}さん\n${lines.length ? lines.join("\n") : "（5週間以内の予定はありません）"}\n使える振替：${credits.length}回${credits[0] ? `（${expiryText(credits[0].expiresAt, "")}まで）` : ""}`);
    }
    return [text(`これからの予定\n\n${blocks.join("\n\n") || "（予定はありません）"}`)];
  }
  // menu・その他
  return [text(`${await facilityName()}です。ご用件を選んでください。\nほかのご用件は、このままメッセージを送っていただければスタッフがお返事します。`)];
}

/** Webhook の1イベントを処理する */
export async function handleEvent(ev: Event) {
  const userId = ev.source?.type === "user" ? ev.source.userId : undefined;
  if (!userId) return;
  const reply = (msgs: LineMsg[]) => (ev.replyToken ? replyMessages(ev.replyToken, userId, msgs) : Promise.resolve(false));

  if (ev.type === "follow") {
    await recordLine(userId, { direction: "IN", type: "follow", text: "友だち追加", auto: true });
    await db.lineContact.update({ where: { lineUserId: userId }, data: { followed: true } });
    const member = await db.member.findUnique({ where: { lineUserId: userId } });
    await reply(member ? [text(`友だち追加ありがとうございます。\n欠席連絡・振替予約は下のボタンからできます。`)] : [await linkPrompt()]);
    return;
  }
  if (ev.type === "unfollow") {
    await recordLine(userId, { direction: "IN", type: "unfollow", text: "ブロック・友だち解除", auto: true });
    await db.lineContact.update({ where: { lineUserId: userId }, data: { followed: false } });
    return;
  }
  if (ev.type === "postback" && ev.postback) {
    const data = new URLSearchParams(ev.postback.data);
    await recordLine(userId, { direction: "IN", type: "postback", text: `［ボタン］${describe(data)}`, auto: true });
    await reply(await botAction(userId, data));
    return;
  }
  if (ev.type === "message" && ev.message) {
    const m = ev.message;
    if (m.type === "text") {
      const t = (m.text ?? "").trim();
      const key = KEYWORDS[t.replace(/\s/g, "")];
      if (/^体験(レッスン)?(の?申し?込み?)?$/.test(t.replace(/\s/g, ""))) {
        // 体験の申込み（会員でなくても）：申込みフォームを返す。スタッフも受信箱で見られるように要対応にする
        await recordLine(userId, { direction: "IN", type: "text", text: t, needsReply: true, lineMessageId: m.id });
        await reply([text(`体験レッスンのお申込みは、こちらのフォームからお願いします。\n${appUrl()}/my/trial\n\nこのトークで「お名前・ご希望の曜日」を送っていただいても大丈夫です。スタッフがお返事します。`, [])]);
        return;
      }
      if (key) {
        await recordLine(userId, { direction: "IN", type: "text", text: t, auto: true, lineMessageId: m.id });
        await reply(await botAction(userId, new URLSearchParams({ a: key })));
        return;
      }
      // 自由文：スタッフの対応が必要。欠席・振替の話題ならボタンも案内する
      await recordLine(userId, { direction: "IN", type: "text", text: t, needsReply: true, lineMessageId: m.id });
      if (/欠席|休み|休ませ|振替|振り替え|ふりかえ/.test(t)) {
        const member = await db.member.findUnique({ where: { lineUserId: userId } });
        if (member) await reply([text("メッセージを受け付けました。スタッフが確認してお返事します。\n欠席連絡・振替予約は、下のボタンからすぐに手続きできます。")]);
      }
      return;
    }
    const kind = { image: "[画像]", video: "[動画]", audio: "[音声]", file: `[ファイル] ${m.fileName ?? ""}`, sticker: "[スタンプ]", location: "[位置情報]" }[m.type] ?? `[${m.type}]`;
    await recordLine(userId, { direction: "IN", type: m.type, text: kind, needsReply: m.type !== "sticker", lineMessageId: m.id });
  }
}

function describe(d: URLSearchParams) {
  return { absent_menu: "欠席連絡", absent: "欠席する回を選択", absent_ok: "欠席を確定", makeup_menu: "振替予約", makeup: "振替先を選択", makeup_ok: "振替を確定", schedule: "予定確認", menu: "メニュー" }[d.get("a") ?? ""] ?? "操作";
}
