import { z } from "zod";
import { db } from "@/lib/db";
import { handle, json, readJson, requireAppUser } from "@/lib/swinglab/http";

export const dynamic = "force-dynamic";

const logoutSchema = z.object({ pushToken: z.string().max(300).optional() }).passthrough();

/**
 * POST /api/swinglab/auth/logout：このトークンを無効にする（スタッフは { pushToken } を送るとその端末の通知も止める）
 * 本文は 4KB まで（大きすぎる・形が違う本文は無視してログアウトだけ行う）。18歳未満の本人もログアウトはできる
 */
export const POST = handle(async (req: Request) => {
  const u = await requireAppUser(req);
  const body = await readJson(req, logoutSchema, 4 * 1024).catch(() => null);
  if (u.kind === "staff" && typeof body?.pushToken === "string") {
    await db.swingPushToken.deleteMany({ where: { token: body.pushToken, staffId: u.staff.id } });
  }
  await db.swingAppToken.deleteMany({ where: { id: u.tokenId } });
  return json({ ok: true });
});
