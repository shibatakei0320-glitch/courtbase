import type { Invoice, Member, Setting } from "@prisma/client";
import { BRAND } from "@/lib/brand";
import { PAY_METHOD, fmtDate, yen } from "@/lib/format";
import type { Line } from "@/lib/tuition";

/** 月謝の領収書（印刷・PDF保存用）。管理画面と会員ページで共通 */
export function TuitionReceipt({ inv, member, setting, to, method }: { inv: Invoice; member: Member; setting: Setting | null; to: string; method?: string | null }) {
  const issuer = setting?.legalSeller || setting?.facilityName || BRAND;
  const tax = Math.floor((inv.amount * 10) / 110);
  return (
    <article className="mx-auto max-w-2xl rounded-2xl bg-white px-8 py-10 text-[#1A2420] print:rounded-none print:px-0">
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-3xl font-medium tracking-[0.4em]">領収書</h1>
        <dl className="text-right text-xs leading-relaxed text-[#1A2420]/70">
          <div>No. T{inv.month.replace("-", "")}-{String(member.memberNo).padStart(4, "0")}</div>
          <div>発行日 {fmtDate(new Date())}</div>
        </dl>
      </div>
      <p className="mt-8 border-b border-[#1A2420]/40 pb-1 text-lg">{to}　様</p>
      <div className="mt-8 flex items-baseline justify-between border-y-2 border-[#1A2420] px-2 py-4">
        <span className="text-sm">金額</span>
        <span className="text-4xl font-medium tracking-wide">{yen(inv.amount)}<span className="ml-1 text-base">（税込）</span></span>
      </div>
      <dl className="mt-6 space-y-2 text-sm">
        <div className="flex gap-4"><dt className="w-24 shrink-0 text-[#1A2420]/60">但し</dt><dd>{Number(inv.month.slice(0, 4))}年{Number(inv.month.slice(5))}月分 月謝（{member.lastName} {member.firstName}様）として</dd></div>
        <div className="flex gap-4"><dt className="w-24 shrink-0 text-[#1A2420]/60">内訳</dt><dd>{(inv.lines as Line[]).map((l, i) => <span key={i} className="block">{l.label}　{yen(l.amount)}</span>)}</dd></div>
        <div className="flex gap-4"><dt className="w-24 shrink-0 text-[#1A2420]/60">お支払日</dt><dd>{fmtDate(inv.paidAt)}</dd></div>
        {method && <div className="flex gap-4"><dt className="w-24 shrink-0 text-[#1A2420]/60">お支払方法</dt><dd>{PAY_METHOD[method as keyof typeof PAY_METHOD] ?? method}</dd></div>}
        <div className="flex gap-4"><dt className="w-24 shrink-0 text-[#1A2420]/60">内消費税</dt><dd>{yen(tax)}（10%対象）</dd></div>
      </dl>
      <p className="mt-6 text-sm">上記正に領収いたしました。</p>
      <div className="mt-10 text-right text-sm leading-relaxed">
        <p className="font-medium">{issuer}</p>
        {setting?.legalAddress && <p className="text-[#1A2420]/70">{setting.legalAddress}</p>}
        {setting?.legalPhone && <p className="text-[#1A2420]/70">TEL {setting.legalPhone}</p>}
      </div>
    </article>
  );
}
