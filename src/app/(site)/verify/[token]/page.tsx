import Link from "next/link";
import { AuthCard } from "@/components/site/ui";
import { verifyEmail } from "../../actions";

export const metadata = { title: "メールアドレスの確認" };

export default async function Verify({ params }: { params: Promise<{ token: string }> }) {
  const ok = await verifyEmail((await params).token);
  return (
    <AuthCard title={ok ? "確認が完了しました" : "URLが無効です"}>
      <p className="text-sm text-slate-600">{ok ? "メールアドレスの確認が完了しました。" : "このURLは無効か期限切れです。マイページから確認メールを再送してください。"}</p>
      <Link href="/my" className="btn-navy mt-6 w-full">マイページへ</Link>
    </AuthCard>
  );
}
