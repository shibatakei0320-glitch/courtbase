import { db } from "@/lib/db";
import { forbidden, handle, json, readJson, requireAppUser } from "@/lib/swinglab/http";
import { pushTokenSchema } from "@/lib/swinglab/schema";

export const dynamic = "force-dynamic";

/** POST /api/swinglab/push-token { token: "ExponentPushToken[...]" }（コーチのみ。会員への通知は LINE） */
export const POST = handle(async (req: Request) => {
  const u = await requireAppUser(req);
  if (u.kind !== "staff") throw forbidden("会員への通知は LINE で届きます");
  const { token } = await readJson(req, pushTokenSchema);
  await db.swingPushToken.upsert({ where: { token }, create: { token, staffId: u.staff.id }, update: { staffId: u.staff.id } });
  return json({ ok: true });
});

/** DELETE /api/swinglab/push-token { token }：この端末の通知を止める */
export const DELETE = handle(async (req: Request) => {
  const u = await requireAppUser(req);
  if (u.kind !== "staff") throw forbidden();
  const { token } = await readJson(req, pushTokenSchema);
  await db.swingPushToken.deleteMany({ where: { token, staffId: u.staff.id } });
  return json({ ok: true });
});
