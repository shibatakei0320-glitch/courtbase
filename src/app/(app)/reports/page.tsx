import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { fromJst, yen } from "@/lib/format";
import { WEEKDAYS, enrolledCount, monthKey } from "@/lib/school";
import { monthLabel, monthRange, shiftMonth } from "@/lib/tuition";

export const metadata = { title: "経営の数字" };

const KINDS = [
  { key: "JUNIOR_ACADEMY", label: "ジュニア アカデミー" },
  { key: "JUNIOR_ENJOY", label: "ジュニア エンジョイ" },
  { key: "ADULT_ACADEMY", label: "成人 アカデミー" },
  { key: "ADULT_ENJOY", label: "成人 エンジョイ" },
] as const;

export default async function ReportsPage() {
  await requireStaff(["OWNER", "ADMIN"]);
  const now = new Date();
  const thisMonth = monthKey(now);
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(thisMonth, i - 11));
  const from = monthRange(months[0]).start;
  const [enrollments, invoices, payments, trials, classes] = await Promise.all([
    db.enrollment.findMany({ include: { schoolClass: true, plan: true } }),
    db.invoice.findMany({ where: { month: { gte: months[0] }, status: { not: "VOID" } }, select: { month: true, amount: true, status: true, paymentId: true } }),
    db.payment.findMany({ where: { paidAt: { gte: from }, refundedAt: null }, select: { id: true, amount: true, paidAt: true } }),
    db.trial.findMany({ where: { createdAt: { gte: from } }, select: { createdAt: true, status: true } }),
    db.schoolClass.findMany({ where: { active: true }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }] }),
  ]);

  // 月の基準日：過去の月は月末、今月は今日
  const at = (m: string) => (m === thisMonth ? now : new Date(monthRange(m).end.getTime() - 1));
  const covers = (e: (typeof enrollments)[number], d: Date) => e.startDate <= d && (!e.endDate || e.endDate >= fromJst(new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10)));
  const kindOf = (e: (typeof enrollments)[number]) => {
    const t = e.schoolClass?.target ?? e.plan?.target;
    const c = e.schoolClass?.course ?? e.plan?.course;
    return t && c ? `${t}_${c}` : "OTHER";
  };
  // 会員ごとの最初の在籍開始と最後の在籍終了（入会・退会の判定）
  const span = new Map<string, { first: Date; last: Date | null }>();
  for (const e of enrollments) {
    const s = span.get(e.memberId);
    if (!s) span.set(e.memberId, { first: e.startDate, last: e.endDate });
    else span.set(e.memberId, { first: e.startDate < s.first ? e.startDate : s.first, last: !s.last || !e.endDate ? null : e.endDate > s.last ? e.endDate : s.last });
  }
  const invoicePays = new Set(invoices.map((i) => i.paymentId).filter(Boolean));
  const rows = months.map((m) => {
    const d = at(m);
    const active = enrollments.filter((e) => covers(e, d));
    const members = new Set(active.map((e) => e.memberId));
    const byKind = Object.fromEntries(KINDS.map((k) => [k.key, new Set(active.filter((e) => kindOf(e) === k.key).map((e) => e.memberId)).size]));
    const joins = [...span.values()].filter((s) => monthKey(s.first) === m).length;
    const leaves = [...span.values()].filter((s) => s.last && monthKey(s.last) === m).length;
    const prev = new Set(enrollments.filter((e) => covers(e, new Date(monthRange(m).start.getTime() - 1))).map((e) => e.memberId)).size;
    const inv = invoices.filter((i) => i.month === m);
    const other = payments.filter((p) => monthKey(p.paidAt) === m && !invoicePays.has(p.id)).reduce((a, p) => a + p.amount, 0);
    const tr = trials.filter((t) => monthKey(t.createdAt) === m);
    return {
      m,
      members: members.size,
      byKind,
      joins,
      leaves,
      churn: prev ? Math.round((leaves / prev) * 1000) / 10 : null,
      billed: inv.reduce((a, i) => a + i.amount, 0),
      paid: inv.filter((i) => i.status === "PAID").reduce((a, i) => a + i.amount, 0),
      other,
      trials: tr.length,
      trialJoined: tr.filter((t) => t.status === "JOINED").length,
    };
  });
  const cur = rows.at(-1)!;
  const last3 = rows.slice(-3);
  const churn3 = (() => {
    const l = last3.reduce((a, r) => a + r.leaves, 0);
    const base = rows.at(-4)?.members ?? 0;
    return base ? Math.round((l / base) * 1000) / 10 : null;
  })();
  const fills = (await Promise.all(classes.map(async (c) => ({ c, n: await enrolledCount(c.id) })))).sort((a, b) => b.n / b.c.capacity - a.n / a.c.capacity);
  const totalCap = fills.reduce((a, f) => a + f.c.capacity, 0);
  const totalIn = fills.reduce((a, f) => a + f.n, 0);
  const short = (m: string) => `${Number(m.slice(5))}月`;

  return (
    <>
      <PageHeader title="経営の数字" />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label="在籍者数（今日）" value={`${cur.members}名`} sub={`先月末 ${rows.at(-2)?.members ?? 0}名`} />
        <Tile label="今月の入会・退会" value={`+${cur.joins}／−${cur.leaves}`} sub={`年間 +${rows.reduce((a, r) => a + r.joins, 0)}／−${rows.reduce((a, r) => a + r.leaves, 0)}`} />
        <Tile label="退会率（直近3か月）" value={churn3 == null ? "—" : `${churn3}%`} sub="3か月の退会÷3か月前の在籍" />
        <Tile label="クラスの埋まり具合" value={totalCap ? `${Math.round((totalIn / totalCap) * 100)}%` : "—"} sub={`在籍 ${totalIn}／定員 ${totalCap}`} />
        <Tile label={`${monthLabel(thisMonth)}の月謝`} value={yen(cur.billed)} sub={`入金済 ${yen(cur.paid)}`} />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Bars title="在籍者数の推移（月末）" data={rows.map((r) => ({ x: short(r.m), v: r.members, tip: `${monthLabel(r.m)}　${r.members}名` }))} unit="名" />
        <Bars title="月謝の請求額" data={rows.map((r) => ({ x: short(r.m), v: r.billed, tip: `${monthLabel(r.m)}　請求 ${yen(r.billed)}・入金済 ${yen(r.paid)}` }))} money />
      </div>

      <section className="card mb-6 overflow-x-auto">
        <h2 className="border-b px-4 py-3 font-semibold">月ごとの数字</h2>
        <table className="table text-sm">
          <thead>
            <tr>
              <th>月</th><th className="text-right">在籍</th>
              {KINDS.map((k) => <th key={k.key} className="text-right text-xs">{k.label}</th>)}
              <th className="text-right">入会</th><th className="text-right">退会</th><th className="text-right">退会率</th>
              <th className="text-right">月謝 請求</th><th className="text-right">入金済</th><th className="text-right">その他の売上</th><th className="text-right">体験→入会</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.m}>
                <td className="whitespace-nowrap"><Link className="hover:underline" href={`/enrollments?month=${r.m}`}>{monthLabel(r.m)}</Link></td>
                <td className="text-right font-medium">{r.members}</td>
                {KINDS.map((k) => <td key={k.key} className="text-right text-slate-600">{r.byKind[k.key]}</td>)}
                <td className="text-right">{r.joins || ""}</td>
                <td className="text-right">{r.leaves || ""}</td>
                <td className="text-right text-slate-600">{r.churn == null ? "" : `${r.churn}%`}</td>
                <td className="text-right">{r.billed ? yen(r.billed) : ""}</td>
                <td className="text-right text-slate-600">{r.paid ? yen(r.paid) : ""}</td>
                <td className="text-right text-slate-600">{r.other ? yen(r.other) : ""}</td>
                <td className="text-right text-slate-600">{r.trials ? `${r.trials}→${r.trialJoined}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-4 py-2 text-xs text-slate-500">その他の売上：ガット張替・イベント参加費など、月謝以外の入金。体験→入会：その月に申し込んだ体験の件数と、そのうち入会した人数。</p>
      </section>

      <section className="card">
        <h2 className="border-b px-4 py-3 font-semibold">クラスの埋まり具合（今日）</h2>
        <ul className="divide-y">
          {fills.map(({ c, n }) => {
            const pct = c.capacity ? Math.min(100, Math.round((n / c.capacity) * 100)) : 0;
            return (
              <li key={c.id} className="grid grid-cols-[minmax(10rem,1.4fr)_2fr_5rem] items-center gap-3 px-4 py-2 text-sm" title={`${c.name}　${n}／${c.capacity}名`}>
                <Link className="truncate hover:underline" href={`/classes/${c.id}`}>{WEEKDAYS[c.weekday]} {c.startTime} {c.name}</Link>
                <span className="h-2.5 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full ${n >= c.capacity ? "bg-brand-700" : "bg-brand-500"}`} style={{ width: `${pct}%` }} /></span>
                <span className="text-right tabular-nums">{n}／{c.capacity}{n >= c.capacity && <span className="ml-1 text-xs text-slate-500">満</span>}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card px-4 py-3">
      <span className="block text-xs text-slate-500">{label}</span>
      <span className="block text-2xl font-bold tabular-nums">{value}</span>
      <span className="block text-xs text-slate-500">{sub}</span>
    </div>
  );
}

/** 1系列の縦棒（マウスを乗せると値） */
function Bars({ title, data, unit = "", money }: { title: string; data: { x: string; v: number; tip: string }[]; unit?: string; money?: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.v));
  const fmt = (v: number) => (money ? (v >= 10000 ? `${Math.round(v / 1000) / 10}万` : yen(v)) : `${v}${unit}`);
  return (
    <section className="card p-4">
      <h2 className="mb-1 font-semibold">{title}</h2>
      <p className="mb-3 text-xs text-slate-500">最大 {money ? yen(max) : `${max}${unit}`}</p>
      <div className="flex h-40 items-end gap-1.5 border-b border-slate-200">
        {data.map((d, i) => (
          <div key={i} className="group relative flex h-full flex-1 flex-col justify-end" title={d.tip}>
            {i === data.length - 1 && <span className="mb-1 text-center text-[11px] font-medium text-slate-700">{fmt(d.v)}</span>}
            <span className="block rounded-t bg-brand-500 transition group-hover:bg-brand-700" style={{ height: `${(d.v / max) * 100}%`, minHeight: d.v ? 2 : 0 }} />
            <span className="pointer-events-none absolute -top-7 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-800 px-2 py-1 text-[11px] text-white group-hover:block">{d.tip}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5">
        {data.map((d, i) => <span key={i} className="flex-1 text-center text-[10px] text-slate-500">{d.x}</span>)}
      </div>
    </section>
  );
}
