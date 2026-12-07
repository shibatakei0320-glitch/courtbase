import { audit } from "@/lib/audit";
import { checkStaffPassword } from "@/lib/staff-login";
import { issueAppToken } from "@/lib/swinglab/auth";
import { ApiError, handle, json, readJson } from "@/lib/swinglab/http";
import { staffLoginSchema } from "@/lib/swinglab/schema";
import { isSwingCoach } from "@/lib/swinglab/shares";

export const dynamic = "force-dynamic";

/** POST /api/swinglab/auth/staff { email, password } → { token, expiresAt, user }（5回失敗で15分ロック。管理画面と共通） */
export const POST = handle(async (req: Request) => {
  const { email, password } = await readJson(req, staffLoginSchema);
  if (!email || !password) throw new ApiError(400, "invalid_input", "メールアドレスとパスワードを入力してください");
  const r = await checkStaffPassword(email, password, "swinglab.login");
  if (!r.ok && r.reason === "locked") {
    throw new ApiError(423, "locked", "ログイン試行回数が上限に達しました。しばらく時間をおいて再度お試しください", { lockedUntil: r.lockedUntil.toISOString() });
  }
  if (!r.ok) throw new ApiError(401, "invalid_credentials", "メールアドレスまたはパスワードが正しくありません");
  const { staff } = r;
  if (staff.mustChangePassword) throw new ApiError(403, "must_change_password", "管理画面でパスワードを変更してから、ログインしてください");
  const { token, expiresAt } = await issueAppToken({ staffId: staff.id });
  await audit(staff.id, "swinglab.login.success", staff.email);
  return json({ token, expiresAt, user: { kind: "staff", id: staff.id, name: staff.name, role: staff.role, canCoach: await isSwingCoach(staff.id) } });
});
