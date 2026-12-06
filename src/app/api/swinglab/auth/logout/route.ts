import { db } from "@/lib/db";
import { handle, json, requireAppUser } from "@/lib/swinglab/http";

export const dynamic = "force-dynamic";

/** POST /api/swinglab/auth/logout：このトークンを無効にする（スタッフは { pushToken } を送るとその端末の通知も止める） */
export const POST = handle(async (req: Request) => {
  const u = await requireAppUser(req);
  const body = (await req.json().catch(() => null)) as { pushToken?: unknown } | null;
  if (u.kind === "staff" && typeof body?.pushToken === "string") {
    await db.swingPushToken.deleteMany({ where: { token: body.pushToken, staffId: u.staff.id } });
  }
  await db.swingAppToken.deleteMany({ where: { id: u.tokenId } });
  return json({ ok: true });
});
