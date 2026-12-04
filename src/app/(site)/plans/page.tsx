import { db } from "@/lib/db";
import { getCurrentMember } from "@/lib/member-auth";
import { stripeEnabled } from "@/lib/stripe";
import { PLAN_KIND, yen } from "@/lib/format";
import { Alert, PageTitle } from "@/components/site/ui";
import { buyPlan } from "../actions";

export const metadata = { title: "料金プラン" };

export default async function PlansPage({ searchParams }: { searchParams: Promise<{ pay?: string }> }) {
  const sp = await searchParams;
  const [plans, member] = await Promise.all([db.plan.findMany({ where: { active: true, public: true }, orderBy: { sortOrder: "asc" } }), getCurrentMember()]);
  const online = stripeEnabled();
  return (
    <>
      <PageTitle eyebrow="PRICE" title="料金プラン" lead="ライフスタイルに合わせてお選びください。月額・回数券はオンラインで購入できます。" />
      <div className="mx-auto max-w-6xl px-4 py-10">
        {sp.pay === "disabled" && <div className="mb-6"><Alert>現在オンライン決済は準備中です。受付にてお申し込みください。</Alert></div>}
        <div className="grid gap-6 md:grid-cols-3">
          {plans.map((p) => {
            const current = member?.planId === p.id && p.kind === "MONTHLY";
            return (
              <div key={p.id} className={`flex flex-col rounded-3xl border p-7 ${p.kind === "MONTHLY" ? "border-brand-900 bg-brand-950 text-white" : "border-slate-200 bg-white"}`}>
                <p className={`text-xs font-bold tracking-widest ${p.kind === "MONTHLY" ? "text-ball-300" : "text-brand-500"}`}>{PLAN_KIND[p.kind]}</p>
                <p className="mt-2 text-xl font-black">{p.name}</p>
                <p className="mt-4 font-display text-4xl font-extrabold">{yen(p.price)}<span className="text-sm font-medium opacity-70">{p.kind === "MONTHLY" ? " / 月" : p.kind === "TICKET" ? ` / ${p.ticketCount}回` : " / 回"}</span></p>
                {p.description && <p className="mt-4 whitespace-pre-line text-sm leading-7 opacity-80">{p.description}</p>}
                <div className="mt-auto pt-6">
                  {p.kind === "DROP_IN" ? (
                    <p className="text-xs opacity-70">各枠の予約時にお支払いください</p>
                  ) : current ? (
                    <p className="rounded-full bg-white/10 py-2 text-center text-sm font-bold">ご契約中</p>
                  ) : online ? (
                    <form action={buyPlan}>
                      <input type="hidden" name="planId" value={p.id} />
                      <button className={`w-full py-3 ${p.kind === "MONTHLY" ? "btn-ball" : "btn-navy"}`}>{member ? "オンラインで申し込む" : "ログインして申し込む"}</button>
                    </form>
                  ) : (
                    <p className="text-xs opacity-70">受付にてお申し込みください</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-8 text-xs text-slate-500">表示価格は税込です。月額プランは毎月自動更新され、マイページからいつでも解約できます。</p>
      </div>
    </>
  );
}
