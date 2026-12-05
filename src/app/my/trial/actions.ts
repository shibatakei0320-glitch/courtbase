"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { str, type ActionState } from "@/lib/action";
import { getCurrentMember } from "@/lib/member-auth";
import { trialFields } from "@/lib/trial";

/** 体験レッスンの申込み（ログイン不要）。会員がログインしていれば、そのLINEに日程を送れるようにする */
export async function applyTrial(_: ActionState, fd: FormData): Promise<ActionState> {
  if (str(fd, "website")) redirect("/my/trial?sent=1"); // ボット対策（見えない欄）
  const f = trialFields(fd);
  if (!f.lastName || !f.firstName) return { error: "体験される方のお名前（姓・名）を入力してください" };
  if (!f.phone && !f.email) return { error: "ご連絡先（電話番号かメールアドレス）を入力してください" };
  if (f.target === "JUNIOR" && !f.guardianName) return { error: "保護者の方のお名前を入力してください" };
  const since = new Date(Date.now() - 10 * 60_000);
  if (await db.trial.findFirst({ where: { lastName: f.lastName, firstName: f.firstName, createdAt: { gte: since } } })) redirect("/my/trial?sent=1");
  const me = await getCurrentMember();
  const t = await db.trial.create({ data: { ...f, lineUserId: me?.lineUserId ?? null } });
  await audit(null, "trial.apply", t.id, `${f.lastName} ${f.firstName}`);
  redirect("/my/trial?sent=1");
}
