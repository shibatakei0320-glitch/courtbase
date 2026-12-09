import { db } from "@/lib/db";
import { consumeAuthCode, issueAppToken } from "@/lib/swinglab/auth";
import { ApiError, handle, json, readJson } from "@/lib/swinglab/http";
import { exchangeSchema } from "@/lib/swinglab/schema";
import { audit } from "@/lib/audit";
import { fullName } from "@/lib/swinglab/shares";
import { isMinor } from "@/lib/swinglab/consent";

export const dynamic = "force-dynamic";

/**
 * POST /api/swinglab/auth/exchange { code, codeVerifier } → { token, expiresAt, user }
 * codeVerifier は start で送った code_challenge（S256）の元。合わなければコードは使用済みになり 400 invalid_code
 */
export const POST = handle(async (req: Request) => {
  const { code, codeVerifier } = await readJson(req, exchangeSchema);
  const r = await consumeAuthCode(code, codeVerifier);
  if ("error" in r) {
    if (r.error === "pkce") await audit(null, "swinglab.login.pkce_failed");
    throw new ApiError(400, "invalid_code", "ログインの有効期限が切れました。もう一度ログインしてください");
  }
  const member = await db.member.findUnique({ where: { id: r.memberId } });
  if (!member || member.status === "WITHDRAWN") throw new ApiError(403, "withdrawn", "退会済みのため、ログインできません");
  const { token, expiresAt } = await issueAppToken({ memberId: member.id });
  await audit(null, "swinglab.login.success", undefined, `member:${member.id}`);
  const minor = isMinor(member);
  return json({ token, expiresAt, user: { kind: "member", id: member.id, name: fullName(member), minor, readOnly: minor } });
});
