import Link from "next/link";
import { db } from "@/lib/db";
import { SLOT_KIND, addDays, fmtTime, fmtWeekday, fromJst, jstDateKey } from "@/lib/format";
import { PageTitle } from "@/components/site/ui";

export const metadata = { title: "スケジュール・予約" };

export default async function PublicSchedule({ searchParams }: { searchParams: Promise<{ date?: string; kind?: string }> }) {
  const sp = await searchParams;
  const today = jstDateKey(new Date());
  const start = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date >= today ? sp.date : today;
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const kind = sp.kind && sp.kind in SLOT_KIND ? (sp.kind as keyof typeof SLOT_KIND) : undefined;
  const slots = await db.slot.findMany({
    where: { status: "OPEN", startsAt: { gte: fromJst(start), lt: fromJst(addDays(start, 7)) }, ...(kind ? { kind } : {}) },
    include: { court: true, program: true, instructor: { select: { name: true } }, _count: { select: { reservations: { where: { status: { in: ["RESERVED", "ATTENDED"] } } } } } },
    orderBy: { startsAt: "asc" },
  });
  const now = new Date();
  const href = (d: string, k = sp.kind) => `/schedule?date=${d}${k ? `&kind=${k}` : ""}`;
  return (
    <>
      <PageTitle eyebrow="SCHEDULE" title="スケジュール・予約" lead="参加したい枠を選んで予約してください。予約には会員登録（無料）が必要です。" />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="mb-6 flex flex-wrap items-center gap-2">
          {start > today && <Link className="btn-ghost btn-sm" href={href(addDays(start, -7) < today ? today : addDays(start, -7))}>← 前の週</Link>}
          <Link className="btn-ghost btn-sm" href={href(addDays(start, 7))}>次の週 →</Link>
          <div className="ml-auto flex flex-wrap gap-2">
            <Link href={href(start, "")} className={`btn-sm btn rounded-full ${!kind ? "bg-brand-900 text-white" : "border border-slate-300 bg-white"}`}>すべて</Link>
            {Object.entries(SLOT_KIND).map(([k, v]) => (
              <Link key={k} href={href(start, k)} className={`btn-sm btn rounded-full ${kind === k ? "bg-brand-900 text-white" : "border border-slate-300 bg-white"}`}>{v}</Link>
            ))}
          </div>
        </div>
        <div className="space-y-8">
          {days.map((d) => {
            const list = slots.filter((s) => jstDateKey(s.startsAt) === d);
            return (
              <section key={d}>
                <h2 className={`mb-3 border-l-4 pl-3 text-lg font-bold ${d === today ? "border-ball-500" : "border-brand-500"}`}>
                  {fmtWeekday(fromJst(d))}{d === today && <span className="ml-2 text-xs font-bold text-ball-600">TODAY</span>}
                </h2>
                {list.length === 0 ? <p className="text-sm text-slate-400">予約受付枠はありません</p> : (
                  <ul className="divide-y overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    {list.map((s) => {
                      const left = s.capacity - s._count.reservations;
                      const past = s.startsAt <= now;
                      return (
                        <li key={s.id}>
                          <Link href={`/schedule/${s.id}`} className={`flex items-center gap-4 px-4 py-4 hover:bg-brand-50 ${past ? "pointer-events-none opacity-40" : ""}`}>
                            <span className="w-24 shrink-0 font-display text-lg font-bold text-brand-950">{fmtTime(s.startsAt)}<span className="block text-xs font-medium text-slate-400">〜{fmtTime(s.endsAt)}</span></span>
                            <span className="min-w-0 flex-1">
                              <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: s.program?.color ?? "#1849a8" }} />
                              <span className="font-bold">{s.title}</span>
                              <span className="block truncate text-xs text-slate-500">{SLOT_KIND[s.kind]}・{s.court.name}{s.instructor ? `・${s.instructor.name}` : ""}</span>
                            </span>
                            <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${past ? "bg-slate-100 text-slate-500" : left <= 0 ? "bg-red-50 text-red-600" : left <= 2 ? "bg-amber-50 text-amber-700" : "bg-ball-100 text-ball-600"}`}>
                              {past ? "受付終了" : left <= 0 ? "満員" : `残り${left}`}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
