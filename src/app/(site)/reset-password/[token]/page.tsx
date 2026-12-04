import { ActionForm, Submit } from "@/components/ActionForm";
import { AuthCard } from "@/components/site/ui";
import { PASSWORD_RULE } from "@/lib/password";
import { memberReset } from "../../actions";

export const metadata = { title: "パスワード設定" };

export default async function Reset({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <AuthCard title="新しいパスワードの設定">
      <ActionForm action={memberReset} className="space-y-4">
        <input type="hidden" name="token" value={token} />
        <label className="block"><span className="label">新しいパスワード</span><input className="input" type="password" name="password" autoComplete="new-password" minLength={8} required /><span className="mt-1 block text-xs text-slate-500">{PASSWORD_RULE}</span></label>
        <label className="block"><span className="label">確認用</span><input className="input" type="password" name="confirm" autoComplete="new-password" required /></label>
        <Submit className="btn-ball w-full py-3">設定してログイン</Submit>
      </ActionForm>
    </AuthCard>
  );
}
