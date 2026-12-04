import Link from "next/link";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { WEEKDAYS, enrolledCount, gradeLabel, todayKey } from "@/lib/school";
import { addWait, enrollWait, notifyWait, removeWait } from "./actions";

export const metadata = { title: "キャンセル待ち" };

export default async function WaitlistPage() {
  await requireStaff();
  const [classes, members, waits] = await Promise.all([
    db.schoolClass.findMany({ where: { active: true }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }] }),
    db.member.findMany({ where: { status: { not: "WITHDRAWN" } }, select: { id: true, lastName: true, firstName: true, lastKana: true }, orderBy: [{ lastKana: "asc" }, { lastName: "asc" }] }),
    db.classWaitlist.findMany({ include: { member: { include: { guardian: true } }, schoolClass: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const byClass = new Map<string, typeof waits>();
  for (const w of waits) byClass.set(w.classId, [...(byClass.get(w.classId) ?? []), w]);
  const groups = await Promise.all(
    [...byClass.entries()].map(async ([id, list]) => {
      const c = list[0].schoolClass;
      const count = await enrolledCount(id);
      return { c, list, count, free: Math.max(0, c.capacity - count) };
    }),
  );
  groups.sort((a, b) => b.free - a.free || a.c.weekday - b.c.weekday || a.c.startTime.localeCompare(b.c.startTime));
  const cls = (c: (typeof classes)[number]) => `${WEEKDAYS[c.weekday]} ${c.startTime} ${c.name}`;

  return (
    <>
      <PageHeader title="キャンセル待ち" />
      <p className="mb-4 text-sm text-slate-600">満員のクラスに入りたい人を、申し込んだ順に並べておきます。空きが出たクラスは上に「空きあり」で表示されます。1番目の人にLINEでお知らせし、お返事があれば「在籍に登録」を押してください。</p>

      <div className="card mb-6 p-4">
        <h2 className="mb-3 font-semibold">キャンセル待ちに登録</h2>
        <ActionForm action={addWait} resetOnSuccess className="grid gap-3 md:grid-cols-[2fr_1.3fr_1.5fr_auto] md:items-end">
          <label className="block"><span className="label">クラス</span>
            <select className="input" name="classId" required defaultValue="">
              <option value="" disabled>選んでください</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{cls(c)}</option>)}
            </select>
          </label>
          <label className="block"><span className="label">会員</span>
            <select className="input" name="memberId" required defaultValue="">
              <option value="" disabled>選んでください</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.lastName} {m.firstName}</option>)}
            </select>
          </label>
          <label className="block"><span className="label">メモ</span><input className="input" name="note" placeholder="例：火曜ならどちらでも可" /></label>
          <Submit>登録</Submit>
        </ActionForm>
        <p className="mt-2 text-xs text-slate-500">まだ会員でない方は、先に「体験レッスン」か「会員」で登録してください。</p>
      </div>

      {groups.length === 0 ? <div className="card"><Empty>キャンセル待ちの人はいません</Empty></div> : (
        <div className="space-y-4">
          {groups.map(({ c, list, count, free }) => (
            <section key={c.id} className={`card overflow-hidden ${free > 0 ? "ring-2 ring-emerald-400" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <Link href={`/classes/${c.id}`} className="font-semibold hover:underline">{cls(c)}</Link>
                <span className="flex items-center gap-2 text-sm">
                  在籍 {count}／定員 {c.capacity}
                  {free > 0 ? <Badge tone="green">空きあり {free}名</Badge> : <Badge tone="gray">満員</Badge>}
                </span>
              </div>
              <ol className="divide-y">
                {list.map((w, i) => (
                  <li key={w.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                    <span className="w-6 text-center text-lg font-bold text-slate-400">{i + 1}</span>
                    <span className="min-w-[10rem] flex-1">
                      <Link className="font-medium text-brand-700 hover:underline" href={`/members/${w.memberId}`}>{w.member.lastName} {w.member.firstName}</Link>
                      <span className="ml-1 text-xs text-slate-500">{gradeLabel(w.member.birthDate) ?? ""}</span>
                      <span className="block text-xs text-slate-500">{fmtDate(w.createdAt)}から{w.note ? `・${w.note}` : ""}{w.notifiedAt ? `・${fmtDateTime(w.notifiedAt)} にお知らせ済み` : ""}</span>
                    </span>
                    <ActionForm action={notifyWait}>
                      <input type="hidden" name="id" value={w.id} />
                      <Submit className={i === 0 && free > 0 ? "btn-primary btn-sm" : "btn-secondary btn-sm"}>{w.notifiedAt ? "もう一度LINEで知らせる" : "空きをLINEで知らせる"}</Submit>
                    </ActionForm>
                    <ActionForm action={enrollWait} className="flex items-center gap-2 [&>[role]]:mb-0">
                      <input type="hidden" name="id" value={w.id} />
                      <input className="input w-36 py-1 text-sm" type="date" name="startDate" defaultValue={todayKey()} aria-label="開始日" />
                      {free <= 0 && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="over" />定員を超えても入れる</label>}
                      <Submit className="btn-secondary btn-sm">在籍に登録</Submit>
                    </ActionForm>
                    <ActionForm action={removeWait} confirm="キャンセル待ちから外しますか？">
                      <input type="hidden" name="id" value={w.id} />
                      <Submit className="text-xs text-red-700 underline">外す</Submit>
                    </ActionForm>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
