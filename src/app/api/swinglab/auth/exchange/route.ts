import { db } from "@/lib/db";
import { consumeAuthCode, issueAppToken } from "@/lib/swinglab/auth";
import { ApiError, handle, json, readJson } from "@/lib/swinglab/http";
import { exchangeSchema } from "@/lib/swinglab/schema";
import { audit } from "@/lib/audit";
import { fullName } from "@/lib/swinglab/shares";

export const dynamic = "force-dynamic";

/** POST /api/swinglab/auth/exchange { code } → { token, expiresAt, user } */
export const POST = handle(async (req: Request) => {
  const { code } = await readJson(req, exchangeSchema);
  const memberId = await consumeAuthCode(code);
  if (!memberId) throw new ApiError(400, "invalid_code", "ログインの有効期限が切れました。もう一度ログインしてください");
  const member = await db.member.findUnique({ where: { id: memberId } });
  if (!member || member.status === "WITHDRAWN") throw new ApiError(403, "withdrawn", "退会済みのため、ログインできません");
  const { token, expiresAt } = await issueAppToken({ memberId });
  await audit(null, "swinglab.login.success", undefined, `member:${member.id}`);
  return json({ token, expiresAt, user: { kind: "member", id: member.id, name: fullName(member) } });
});
