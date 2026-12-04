"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { str, type ActionState } from "@/lib/action";
import { BRAND } from "@/lib/brand";
import { callName, lineTo } from "@/lib/family";
import { pushLine } from "@/lib/line-message";
import { renewalTargets } from "@/lib/renewal";

const KIND = { insurance: "スポーツ安全保険", association: "協会の登録" } as const;
type Kind = keyof typeof KIND;

/** チェックした会員を「更新済み」にする（または、まとめてLINEでお知らせ） */
export async function renewalAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const kind = str(fd, "kind") as Kind;
  if (!(kind in KIND)) return { error: "不正な操作です" };
  const ids = fd.getAll("memberId").map(String).filter(Boolean);
  if (!ids.length) return { error: "会員を選んでください" };
  const year = renewalTargets()[kind];

  if (str(fd, "do") === "done") {
    await db.member.updateMany({ where: { id: { in: ids } }, data: kind === "insurance" ? { insuranceYear: year } : { associationYear: year } });
    await audit(me.id, `renewal.${kind}.done`, undefined, `${year} ${ids.length}名`);
    revalidatePath("/renewals");
    return { ok: `${ids.length}名を${year}年${kind === "insurance" ? "度" : ""}の${KIND[kind]}済みにしました` };
  }

  const members = await db.member.findMany({ where: { id: { in: ids } }, include: { guardian: true } });
  const head = str(fd, "message").slice(0, 800);
  const s = await db.setting.findUnique({ where: { id: 1 } });
  const byTo = new Map<string, typeof members>();
  const noLine: string[] = [];
  for (const m of members) {
    const to = lineTo(m);
    if (to) byTo.set(to, [...(byTo.get(to) ?? []), m]);
    else noLine.push(`${m.lastName} ${m.firstName}`);
  }
  let sent = 0;
  for (const [to, ms] of byTo) {
    const who = ms.map((m) => callName(m)).join("・");
    const ok = await pushLine(to, `【${s?.facilityName ?? BRAND}】${who}\n${head}`, { staffId: me.id });
    if (ok) sent++;
  }
  await audit(me.id, `renewal.${kind}.notify`, undefined, `${sent}件`);
  return { ok: `${sent}件のLINEを送りました${noLine.length ? `。LINEがつながっていない方（${noLine.join("、")}）には直接ご連絡ください` : ""}` };
}
