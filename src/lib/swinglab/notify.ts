import "server-only";
import { db } from "../db";
import { lineTo } from "../family";
import { isMinor } from "./consent";
import { pushLine } from "../line-message";
import { jstDateKey, fromJst } from "../format";
import { appUrl } from "../url";
import { fill, line, push } from "./copy";

/*
 * SwingLab の通知
 * - コーチ → 会員：LINE（既存の pushLine。本人のLINE → なければ保護者。保護者へ回すのは18歳未満の子だけ：CEO決定 S8）。名前・判定・数値・部位は載せない
 *   同じ共有への10分以内の連投は1通にまとめる。夜間（21時〜8時）は送らず、cron でまとめて送る
 * - 会員 → コーチ：Expo Push。失敗しても本処理は成功させる
 */
const COALESCE_MS = 10 * 60_000;
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

/** 送り先LINE：本人 → 18歳未満なら保護者。18歳以上の子は保護者に回さない（CEO決定 S8） */
type LineMember = { lineUserId: string | null; birthDate: Date | null; guardianId: string | null; guardian: { lineUserId: string | null } | null };
const swingLineTo = (m: LineMember) => lineTo(isMinor(m) ? m : { lineUserId: m.lineUserId, guardian: null });

export const openUrl = (shareId?: string) => `${appUrl()}/swinglab/open${shareId ? `?s=${encodeURIComponent(shareId)}` : ""}`;

function jstHour(d = new Date()) {
  return (d.getTime() - fromJst(jstDateKey(d)).getTime()) / 3600_000;
}
export const isQuietHours = (d = new Date()) => {
  const h = jstHour(d);
  return h >= 21 || h < 8;
};

/** コーチのコメント・送付を会員（ジュニアは保護者）の LINE に知らせる */
export async function notifyMemberLine(shareId: string, kind: "replied" | "sent"): Promise<boolean> {
  try {
    const share = await db.swingShare.findUnique({
      where: { id: shareId },
      select: { id: true, kind: true, lineNotifiedAt: true, member: { select: { lineUserId: true, birthDate: true, guardianId: true, guardian: { select: { lineUserId: true } } } } },
    });
    if (!share) return false;
    const to = swingLineTo(share.member);
    if (!to) return false;
    if (share.lineNotifiedAt && Date.now() - share.lineNotifiedAt.getTime() < COALESCE_MS) return false;
    if (isQuietHours()) {
      await db.swingShare.update({ where: { id: shareId }, data: { lineDeferred: true } });
      return false;
    }
    // 本人にLINEがなく保護者に届くときは「お子さまの」
    const child = !share.member.lineUserId;
    const r = share.kind === "rally";
    const tpl =
      kind === "sent"
        ? r
          ? child
            ? line.rallyCoachSentChild
            : line.rallyCoachSent
          : child
            ? line.coachSentChild
            : line.coachSent
        : r
          ? child
            ? line.rallyCoachRepliedChild
            : line.rallyCoachReplied
          : child
            ? line.coachRepliedChild
            : line.coachReplied;
    const ok = await pushLine(to, fill(tpl, { url: openUrl(shareId) }));
    if (ok) await db.swingShare.update({ where: { id: shareId }, data: { lineNotifiedAt: new Date(), lineDeferred: false } });
    return ok;
  } catch (e) {
    console.error("[swinglab line]", e);
    return false;
  }
}

/** 夜間に止めた LINE 通知を、送り先ごとに1通にまとめて送る（cron から） */
export async function sendDeferredLine(): Promise<number> {
  if (isQuietHours()) return 0;
  const list = await db.swingShare.findMany({
    where: { lineDeferred: true },
    select: { id: true, member: { select: { lineUserId: true, birthDate: true, guardianId: true, guardian: { select: { lineUserId: true } } } } },
    take: 1000,
  });
  const byTo = new Map<string, string[]>();
  for (const s of list) {
    const to = swingLineTo(s.member);
    if (to) byTo.set(to, [...(byTo.get(to) ?? []), s.id]);
  }
  let sent = 0;
  for (const [to, ids] of byTo) {
    const { count } = await db.swingShare.updateMany({ where: { id: { in: ids }, lineDeferred: true }, data: { lineDeferred: false, lineNotifiedAt: new Date() } });
    if (count && (await pushLine(to, fill(line.morningDigest, { count, url: openUrl(ids.length === 1 ? ids[0] : undefined) })))) sent++;
  }
  // LINE の送り先がなくなったものは印だけ外す
  await db.swingShare.updateMany({ where: { lineDeferred: true, id: { in: list.map((s) => s.id) } }, data: { lineDeferred: false } });
  return sent;
}

/** 共有の通知を受け取るコーチ：選ばれたコーチ。施設宛てなら、その会員の在籍クラスの担当コーチ */
export async function coachRecipients(share: { coachId: string | null; toFacility: boolean; memberId: string }): Promise<string[]> {
  if (share.coachId) {
    const s = await db.staff.findFirst({ where: { id: share.coachId, active: true }, select: { id: true } });
    return s ? [s.id] : [];
  }
  if (!share.toFacility) return [];
  const today = fromJst(jstDateKey(new Date()));
  const classes = await db.schoolClass.findMany({
    where: {
      active: true,
      coach: { active: true },
      enrollments: { some: { memberId: share.memberId, startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gte: today } }] } },
    },
    select: { coachId: true },
  });
  return [...new Set(classes.map((c) => c.coachId).filter((x): x is string => Boolean(x)))];
}

type ExpoTicket = { status: "ok" | "error"; message?: string; details?: { error?: string } };

/** コーチ端末へ Expo Push。失敗は記録だけして false */
export async function pushToStaff(staffIds: string[], kind: keyof typeof push, memberName: string, data: Record<string, string>): Promise<boolean> {
  if (!staffIds.length) return false;
  try {
    const tokens = await db.swingPushToken.findMany({ where: { staffId: { in: staffIds }, staff: { active: true } }, select: { token: true } });
    if (!tokens.length) return false;
    const body = fill(push[kind], { member: memberName });
    const messages = tokens.map((t) => ({ to: t.token, body, data, sound: "default", priority: "high" }));
    let ok = false;
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const res = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(chunk),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        console.error("[swinglab push]", res.status, await res.text().catch(() => ""));
        continue;
      }
      ok = true;
      const json = (await res.json().catch(() => null)) as { data?: ExpoTicket[] } | null;
      const gone = (json?.data ?? []).flatMap((t, j) => (t.status === "error" && t.details?.error === "DeviceNotRegistered" ? [chunk[j].to] : []));
      if (gone.length) await db.swingPushToken.deleteMany({ where: { token: { in: gone } } });
    }
    return ok;
  } catch (e) {
    console.error("[swinglab push]", e);
    return false;
  }
}
