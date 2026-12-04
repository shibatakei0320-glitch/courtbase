import { ActionForm, Submit } from "@/components/ActionForm";
import { AuthCard } from "@/components/site/ui";
import { memberForgot } from "../actions";

export const metadata = { title: "パスワード再設定" };

export default function Forgot() {
  return (
    <AuthCard title="パスワード再設定">
      <p className="mb-4 text-sm text-slate-600">ご登録のメールアドレスに、パスワード設定用のURLをお送りします。窓口で会員登録された方も、こちらからパスワードを設定できます。</p>
      <ActionForm action={memberForgot} className="space-y-4">
        <label className="block"><span className="label">メールアドレス</span><input className="input" type="email" name="email" required /></label>
        <Submit className="btn-ball w-full py-3">送信する</Submit>
      </ActionForm>
    </AuthCard>
  );
}
