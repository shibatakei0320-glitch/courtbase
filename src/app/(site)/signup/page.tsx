import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, Submit } from "@/components/ActionForm";
import { AuthCard } from "@/components/site/ui";
import { getCurrentMember } from "@/lib/member-auth";
import { PASSWORD_RULE } from "@/lib/password";
import { signup } from "../actions";

export const metadata = { title: "会員登録" };

export default async function Signup() {
  if (await getCurrentMember()) redirect("/my");
  return (
    <AuthCard title="会員登録">
      <ActionForm action={signup} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="label">姓</span><input className="input" name="lastName" autoComplete="family-name" required /></label>
          <label className="block"><span className="label">名</span><input className="input" name="firstName" autoComplete="given-name" required /></label>
          <label className="block"><span className="label">セイ</span><input className="input" name="lastKana" /></label>
          <label className="block"><span className="label">メイ</span><input className="input" name="firstKana" /></label>
        </div>
        <label className="block"><span className="label">メールアドレス</span><input className="input" type="email" name="email" autoComplete="email" required /></label>
        <label className="block"><span className="label">電話番号</span><input className="input" type="tel" name="phone" autoComplete="tel" /></label>
        <label className="block"><span className="label">パスワード</span><input className="input" type="password" name="password" autoComplete="new-password" minLength={8} required /><span className="mt-1 block text-xs text-slate-500">{PASSWORD_RULE}</span></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="agree" className="mt-1" required /><span><Link href="/terms" target="_blank" className="text-brand-600 underline">利用規約・プライバシーポリシー</Link>に同意します</span></label>
        <Submit className="btn-ball w-full py-3">登録する</Submit>
      </ActionForm>
      <p className="mt-6 text-center text-sm">登録済みの方は <Link href="/login" className="font-bold text-brand-600 hover:underline">ログイン</Link></p>
    </AuthCard>
  );
}
