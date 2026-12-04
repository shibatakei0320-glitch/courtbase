import Link from "next/link";
import { db } from "@/lib/db";
import { PLAN_KIND, SLOT_KIND, addDays, fmtTime, fmtWeekday, fromJst, jstDateKey, yen } from "@/lib/format";
import { CourtLines, Section } from "@/components/site/ui";

export default async function Home() {
  const today = jstDateKey(new Date());
  const [setting, slots, plans] = await Promise.all([
    db.setting.findUnique({ where: { id: 1 } }),
    db.slot.findMany({
      where: { status: "OPEN", startsAt: { gte: new Date(), lt: fromJst(addDays(today, 3)) } },
      include: { court: true, program: true, _count: { select: { reservations: { where: { status: { in: ["RESERVED", "ATTENDED"] } } } } } },
      orderBy: { startsAt: "asc" },
      take: 6,
    }),
    db.plan.findMany({ where: { active: true, public: true }, orderBy: { sortOrder: "asc" }, take: 3 }),
  ]);
  const name = setting?.facilityName ?? "PICKLELAND";
  return (
    <>
      <section className="relative overflow-hidden bg-brand-950 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(31,95,214,.55),transparent_60%)]" />
        <CourtLines className="absolute -bottom-10 -right-16 h-[22rem] w-[48rem] text-white opacity-[0.12] sm:right-0" />
        <div className="absolute right-[8%] top-16 hidden h-40 w-40 rounded-full bg-ball-400 shadow-[0_0_80px_rgba(210,234,44,.45)] md:block">
          {[[34, 30], [62, 24], [80, 46], [44, 56], [70, 72], [28, 72], [52, 84]].map(([x, y], i) => (
            <span key={i} className="absolute h-3.5 w-3.5 rounded-full bg-brand-950/80" style={{ left: `${x}%`, top: `${y}%`, transform: "translate(-50%,-50%) scale(.95)" }} />
          ))}
        </div>
        <div className="relative mx-auto max-w-6xl px-4 pb-24 pt-20 sm:pt-28">
          <p className="font-display text-sm font-bold tracking-[0.3em] text-ball-300">PICKLEBALL PARK</p>
          <h1 className="mt-4 text-4xl font-black leading-tight tracking-tight sm:text-6xl">
            {setting?.tagline ?? (<>だれでも、すぐに、<br />ピックルボール。</>)}
          </h1>
          <p className="mt-6 max-w-xl text-base text-brand-100 sm:text-lg">
            {name}は、初めての方から競技志向の方まで楽しめるピックルボール専用コートです。レッスン・オープンプレー・コート貸切をオンラインで24時間予約できます。
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <Link href="/schedule" className="btn-ball px-7 py-3 text-base">空き状況を見る</Link>
            <Link href="/signup" className="btn rounded-full border border-white/30 px-7 py-3 text-base font-bold text-white hover:bg-white/10">無料で会員登録</Link>
          </div>
        </div>
      </section>

      <Section eyebrow="UPCOMING" title="直近のスケジュール">
        {slots.length === 0 ? (
          <p className="text-slate-500">直近の予約受付枠はありません。<Link href="/schedule" className="text-brand-600 underline">スケジュール</Link>をご確認ください。</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {slots.map((s) => {
              const left = s.capacity - s._count.reservations;
              return (
                <Link key={s.id} href={`/schedule/${s.id}`} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                  <div className="flex items-center justify-between text-xs">
                    <span className="rounded-full px-2.5 py-1 font-bold text-white" style={{ background: s.program?.color ?? "#1849a8" }}>{SLOT_KIND[s.kind]}</span>
                    <span className={left > 0 ? "font-bold text-brand-600" : "font-bold text-red-500"}>{left > 0 ? `残り${left}枠` : "満員"}</span>
                  </div>
                  <p className="mt-3 text-lg font-bold text-brand-950 group-hover:text-brand-600">{s.title}</p>
                  <p className="mt-1 text-sm text-slate-500">{fmtWeekday(s.startsAt)} {fmtTime(s.startsAt)}–{fmtTime(s.endsAt)}・{s.court.name}</p>
                </Link>
              );
            })}
          </div>
        )}
        <div className="mt-8"><Link href="/schedule" className="btn-navy px-6">スケジュールをすべて見る →</Link></div>
      </Section>

      <div className="bg-slate-50">
        <Section eyebrow="HOW TO" title="はじめての方へ">
          <ol className="grid gap-6 sm:grid-cols-3">
            {[
              ["01", "会員登録", "メールアドレスで1分で登録。入会金・年会費は施設の料金プランをご確認ください。"],
              ["02", "オンライン予約", "スケジュールから参加したいレッスンや貸切枠を選んで予約。お支払いはオンラインまたは当日受付で。"],
              ["03", "コートへ", "動きやすい服装と室内シューズでお越しください。パドル・ボールのレンタルもご用意しています。"],
            ].map(([n, t, d]) => (
              <li key={n} className="rounded-2xl bg-white p-6 shadow-sm">
                <span className="font-display text-4xl font-black text-ball-500">{n}</span>
                <p className="mt-2 text-lg font-bold text-brand-950">{t}</p>
                <p className="mt-2 text-sm leading-7 text-slate-600">{d}</p>
              </li>
            ))}
          </ol>
        </Section>
      </div>

      {plans.length > 0 && (
        <Section eyebrow="PRICE" title="料金プラン">
          <div className="grid gap-4 sm:grid-cols-3">
            {plans.map((p) => (
              <div key={p.id} className="rounded-2xl border border-slate-200 p-6">
                <p className="text-xs font-bold text-brand-500">{PLAN_KIND[p.kind]}</p>
                <p className="mt-1 text-lg font-bold">{p.name}</p>
                <p className="mt-3 font-display text-3xl font-extrabold text-brand-950">{yen(p.price)}<span className="text-sm font-medium text-slate-500">{p.kind === "MONTHLY" ? " /月" : ""}</span></p>
                {p.description && <p className="mt-3 text-sm text-slate-600">{p.description}</p>}
              </div>
            ))}
          </div>
          <div className="mt-8"><Link href="/plans" className="btn-navy px-6">料金プランの詳細 →</Link></div>
        </Section>
      )}

      <div id="access" className="bg-brand-50">
        <Section eyebrow="ACCESS" title="アクセス">
          <dl className="grid gap-4 text-sm sm:grid-cols-[8rem_1fr]">
            <dt className="font-bold text-brand-900">施設名</dt><dd>{name}</dd>
            {setting?.address && (<><dt className="font-bold text-brand-900">所在地</dt><dd>{setting.address}</dd></>)}
            <dt className="font-bold text-brand-900">営業時間</dt><dd>{setting?.openHour ?? 7}:00 – {setting?.closeHour ?? 23}:00</dd>
            {setting?.phone && (<><dt className="font-bold text-brand-900">電話</dt><dd>{setting.phone}</dd></>)}
            {setting?.accessInfo && (<><dt className="font-bold text-brand-900">交通</dt><dd className="whitespace-pre-line">{setting.accessInfo}</dd></>)}
          </dl>
        </Section>
      </div>
    </>
  );
}
