import Link from "next/link";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { lineTo } from "@/lib/family";
import { PAY_METHOD, fmtDate, yen } from "@/lib/format";
import { monthKey } from "@/lib/school";
import { RESULT_LABEL } from "@/lib/zengin";
import { remindUnpaid } from "../actions";

export const metadata = { title: "未納の一覧" };

export default async function UnpaidPage() {
  await requireStaff();
  const now = monthKey(new Date());
  const list = await db.invoice.findMany({
    where: { status: "UNPAID", month: { lte: now } },
    include: { member: { include: { guardian: true } } },
    orderBy: [{ month: "asc" }],
  });
  // 支払う人（保護者がいれば保護者）ごとにまとめる
  const groups = new Map<string, typeof list>();
  for (const i of list) {
    const k = i.member.guardianId ?? i.memberId;
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  const rows = [...groups.values()].map((invs) => ({ invs, total: invs.reduce((a, i) => a + i.amount, 0), payer: invs[0].member.guardian ?? invs[0].member, line: !!lineTo(invs[0].member), oldest: invs[0].month }));
  rows.sort((a, b) => a.oldest.localeCompare(b.oldest) || b.total - a.total);
  const total = rows.reduce((a, r) => a + r.total, 0);

  return (
    <>
      <PageHeader title="未納の一覧" back="/tuition" />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="card px-4 py-3"><span className="block text-xs text-slate-500">未納の合計（今月まで）</span><span className="block text-xl font-bold text-red-700">{yen(total)}</span></div>
        <div className="card px-4 py-3"><span className="block text-xs text-slate-500">人数（保護者ごと）</span><span className="block text-xl font-bold">{rows.length}名</span></div>
        <div className="card px-4 py-3"><span className="block text-xs text-slate-500">2か月以上たまっている</span><span className="block text-xl font-bold">{rows.filter((r) => new Set(r.invs.map((i) => i.month)).size >= 2).length}名</span></div>
      </div>
      {rows.length === 0 ? <div className="card"><Empty>未納はありません</Empty></div> : (
        <ActionForm action={remindUnpaid} className="space-y-4" confirm="チェックした方にLINEで未納のお知らせを送ります。よろしいですか？">
          <div className="card overflow-x-auto">
            <table className="table">
              <thead><tr><th className="w-8"></th><th>支払う人</th><th>未納の月</th><th className="text-right">合計</th><th>払い方</th><th>お知らせ</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.payer.id}>
                    <td>{r.line && <input type="checkbox" name="invoiceId" value={r.invs.map((i) => i.id).join(",")} defaultChecked aria-label="お知らせする" />}</td>
                    <td className="whitespace-nowrap">
                      <Link className="text-brand-700 hover:underline" href={`/members/${r.payer.id}`}>{r.payer.lastName} {r.payer.firstName}</Link>
                      {!r.line && <span className="ml-1"><Badge>LINEなし</Badge></span>}
                      {r.payer.phone && <span className="block text-xs text-slate-500">☎ {r.payer.phone}</span>}
                    </td>
                    <td className="text-xs">
                      {r.invs.map((i) => (
                        <span key={i.id} className="block">
                          <Link className="hover:underline" href={`/tuition?month=${i.month}&f=UNPAID`}>{Number(i.month.slice(5))}月分</Link>
                          {i.member.id !== r.payer.id && `（${i.member.firstName}）`}　{yen(i.amount)}
                          {i.debitResult && i.debitResult !== "0" && <span className="ml-1 text-red-700">引落不能：{RESULT_LABEL[i.debitResult] ?? ""}</span>}
                        </span>
                      ))}
                    </td>
                    <td className="whitespace-nowrap text-right font-medium">{yen(r.total)}</td>
                    <td className="whitespace-nowrap text-xs">{PAY_METHOD[r.invs[0].member.tuitionMethod]}</td>
                    <td className="whitespace-nowrap text-xs text-slate-500">{r.invs.some((i) => i.remindedAt) ? `${fmtDate(r.invs.map((i) => i.remindedAt).filter(Boolean).sort().at(-1) ?? null)} 送信` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card space-y-3 p-4">
            <label className="block"><span className="label">お知らせの文面（このあとに未納の月・金額・合計が付きます）</span>
              <textarea className="input" name="message" rows={2} defaultValue="月謝のお支払いが確認できていない月があります。" />
            </label>
            <Submit className="btn-primary">チェックした方にLINEで知らせる</Submit>
            <p className="text-xs text-slate-500">入金があったら「月謝」の画面で「入金済」にしてください。</p>
          </div>
        </ActionForm>
      )}
    </>
  );
}
