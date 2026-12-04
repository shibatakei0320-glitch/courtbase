import Link from "next/link";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { PAY_METHOD, fmtDateTime, fmtTime, yen } from "@/lib/format";
import { categoryLabel, entryName } from "@/lib/entry";
import { collectFee, markEvent, undoFee } from "./actions";

export const metadata = { title: "48Kのイベント" };

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ past?: string }> }) {
  await requireStaff();
  const sp = await searchParams;
  const now = new Date();
  const from = new Date(now.getTime() - (sp.past ? 365 : 1) * 86400_000);
  const slots = await db.slot.findMany({
    where: { kind: "EVENT", classId: null, startsAt: sp.past ? { gte: from, lt: now } : { gte: from } },
    include: {
      court: true,
      categories: true,
      reservations: { where: { status: { in: ["RESERVED", "ATTENDED"] } }, include: { member: true, category: true }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { startsAt: sp.past ? "desc" : "asc" },
    take: 40,
  });
  const pays = await db.payment.findMany({ where: { reservationId: { in: slots.flatMap((s) => s.reservations.map((r) => r.id)) }, refundedAt: null } });
  const paid = new Map(pays.map((p) => [p.reservationId!, p]));
  const fee = (s: (typeof slots)[number], r: (typeof slots)[number]["reservations"][number]) => {
    const c = r.category;
    if (!c) return s.price;
    return c.earlyPrice != null && c.earlyUntil && r.createdAt <= c.earlyUntil ? c.earlyPrice : c.price;
  };

  return (
    <>
      <PageHeader
        title="48Kのイベント"
        actions={
          <div className="flex gap-2">
            <Link className="btn-secondary btn-sm" href={sp.past ? "/events" : "/events?past=1"}>{sp.past ? "これからのイベント" : "終わったイベント"}</Link>
            <Link className="btn-primary btn-sm" href="/schedule/new">イベントを作る</Link>
          </div>
        }
      />
      <p className="mb-4 text-sm text-slate-600">スクール主催の大会・イベント・合宿などです。「イベントを作る」で種類を「大会・イベント」にして作ると、会員ページとLINEのメニューから申し込めます。参加費はオンライン決済を使わない場合、当日受付で受け取って「受取」を押します。</p>
      {slots.length === 0 ? <div className="card"><Empty>{sp.past ? "終わったイベントはありません" : "予定しているイベントはありません"}</Empty></div> : (
        <div className="space-y-4">
          {slots.map((s) => {
            const total = s.reservations.reduce((a, r) => a + fee(s, r), 0);
            const got = s.reservations.reduce((a, r) => a + (paid.get(r.id)?.amount ?? 0), 0);
            const cap = s.categories.length ? s.categories.reduce((a, c) => a + c.capacity, 0) : s.capacity;
            return (
              <section key={s.id} className={`card overflow-hidden ${s.status === "CANCELED" ? "opacity-60" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                  <span>
                    <Link href={`/schedule/${s.id}`} className="font-semibold hover:underline">{s.title}</Link>
                    <span className="ml-2 text-sm text-slate-500">{fmtDateTime(s.startsAt)}〜{fmtTime(s.endsAt)}・{s.court.name}</span>
                    {s.status === "CANCELED" && <span className="ml-2"><Badge tone="red">中止</Badge></span>}
                  </span>
                  <span className="flex flex-wrap items-center gap-3 text-sm">
                    <span>申込み <b>{s.reservations.length}</b>／{cap}{s.categories.length ? "組" : "名"}</span>
                    <span>参加費 {yen(got)}／{yen(total)}</span>
                    {total - got > 0 && <Badge tone="yellow">未収 {yen(total - got)}</Badge>}
                    <Link className="btn-secondary btn-sm" href={`/schedule/${s.id}`}>詳細・一斉連絡</Link>
                  </span>
                </div>
                {s.reservations.length === 0 ? <p className="px-4 py-3 text-sm text-slate-500">まだ申込みはありません</p> : (
                  <ul className="divide-y">
                    {s.reservations.map((r) => {
                      const p = paid.get(r.id);
                      const f = fee(s, r);
                      return (
                        <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                          <span className="min-w-[12rem] flex-1">
                            <Link className="font-medium text-brand-700 hover:underline" href={`/members/${r.memberId}`}>{r.member.lastName} {r.member.firstName}</Link>
                            {r.category && <span className="block text-xs text-slate-500">{categoryLabel(r.category)}{r.players.length > 1 || r.teamName ? `・${entryName(r)}` : ""}</span>}
                          </span>
                          <ActionForm action={markEvent}>
                            <input type="hidden" name="id" value={r.id} />
                            <Submit className={`rounded-md border px-3 py-1 text-xs font-medium ${r.status === "ATTENDED" ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}>{r.status === "ATTENDED" ? "参加 ✓" : "参加"}</Submit>
                          </ActionForm>
                          {f <= 0 ? <span className="w-48 text-xs text-slate-500">無料</span> : p ? (
                            <span className="flex w-48 items-center gap-2 text-xs">
                              <Badge tone="green">受取済 {yen(p.amount)}</Badge>{PAY_METHOD[p.method]}
                              {!p.stripePaymentIntentId && (
                                <ActionForm action={undoFee} confirm="受け取りを取り消しますか？"><input type="hidden" name="id" value={r.id} /><Submit className="text-slate-500 underline">取消</Submit></ActionForm>
                              )}
                            </span>
                          ) : (
                            <ActionForm action={collectFee} className="flex w-auto items-center gap-1 [&>[role]]:mb-0">
                              <input type="hidden" name="id" value={r.id} />
                              <input className="input w-24 py-1 text-xs" type="number" name="amount" defaultValue={f} min={0} aria-label="金額" />
                              <select className="input w-20 py-1 text-xs" name="method" defaultValue="CASH"><option value="CASH">現金</option><option value="TRANSFER">振込</option><option value="OTHER">その他</option></select>
                              <Submit className="btn-primary btn-sm">受取</Submit>
                            </ActionForm>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
