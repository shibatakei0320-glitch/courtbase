import { db } from "@/lib/db";
import { PageTitle } from "@/components/site/ui";

export const metadata = { title: "利用規約・プライバシーポリシー" };

export default async function Terms() {
  const s = await db.setting.findUnique({ where: { id: 1 } });
  const op = s?.operatorName ?? s?.facilityName ?? "当施設";
  return (
    <>
      <PageTitle eyebrow="TERMS" title="利用規約・プライバシーポリシー" />
      <article className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-sm leading-7 text-slate-700">
        <p className="rounded-lg bg-amber-50 p-3 text-amber-800">※ ひな形です。公開前に施設の実際の規約内容に差し替えてください。</p>
        <section><h2 className="mb-2 text-lg font-bold text-brand-950">第1条（適用）</h2><p>本規約は、{op}（以下「運営者」）が提供する施設予約サービスの利用条件を定めるものです。</p></section>
        <section><h2 className="mb-2 text-lg font-bold text-brand-950">第2条（予約・キャンセル）</h2><p>予約のキャンセルは開始{s?.cancelDeadlineHours ?? 24}時間前までマイページから行えます。期限後のキャンセル・無断欠席の場合、チケットの返却および料金の返金は行いません。</p></section>
        <section><h2 className="mb-2 text-lg font-bold text-brand-950">第3条（料金・決済）</h2><p>オンライン決済はStripe社のサービスを利用します。カード情報は運営者のサーバーには保存されません。月額プランは解約手続きを行うまで毎月自動更新されます。</p></section>
        <section><h2 className="mb-2 text-lg font-bold text-brand-950">プライバシーポリシー</h2><p>取得した氏名・連絡先・予約履歴は、予約管理、ご連絡、サービス改善の目的にのみ利用し、法令に基づく場合を除き本人の同意なく第三者へ提供しません。</p></section>
      </article>
    </>
  );
}
