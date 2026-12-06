"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { str, type ActionState } from "@/lib/action";

/** 管理者による削除（本人からの依頼・退会時の運用）。操作ログに残す */
export async function adminDeleteShare(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireStaff(["OWNER", "ADMIN"]);
  const id = str(fd, "id");
  const s = await db.swingShare.findUnique({ where: { id }, select: { memberId: true } });
  if (!s) return { error: "見つかりません" };
  await db.swingShare.delete({ where: { id } });
  await audit(me.id, "swinglab.share.admin_delete", id, `member:${s.memberId}`);
  revalidatePath("/swinglab-shares");
  return { ok: "削除しました" };
}
