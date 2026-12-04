import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, Submit } from "@/components/ActionForm";
import { AuthCard } from "@/components/site/ui";
import { getCurrentMember } from "@/lib/member-auth";
import { memberLogin } from "../actions";

export const metadata = { title: "ログイン" };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getCurrentMember()) redirect(next?.startsWith("/") && !next.startsWith("//") ? next : "/my");
  return (
    <AuthCard title="ログイン">
      <ActionForm action={memberLogin} className="space-y-4">
        <input type="hidden" name="next" value={next ?? ""} />
        <label className="block"><span className="label">メールアドレス</span><input className="input" type="email" name="email" autoComplete="username" required /></label>
        <label className="block"><span className="label">パスワード</span><input className="input" type="password" name="password" autoComplete="current-password" required /></label>
        <Submit className="btn-ball w-full py-3">ログイン</Submit>
      </ActionForm>
      <div className="mt-6 space-y-2 text-center text-sm">
        <p><Link href="/forgot-password" className="text-brand-600 hover:underline">パスワードをお忘れの方・はじめてオンラインを使う窓口登録の方</Link></p>
        <p>アカウントをお持ちでない方は <Link href="/signup" className="font-bold text-brand-600 hover:underline">会員登録</Link></p>
      </div>
    </AuthCard>
  );
}
