import Link from "next/link";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtDate, fmtTime, jstDateKey } from "@/lib/format";
import { WEEKDAYS, gradeLabel } from "@/lib/school";
import { TRIAL_OPEN, TRIAL_STATUS, trialWhen } from "@/lib/trial";
import { appUrl } from "@/lib/url";
import { createTrial, deleteTrial, joinTrial, updateTrial } from "./actions";

export const metadata = { title: "体験レッスン" };

export default async function TrialsPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  await requireStaff();
  const sp = await searchParams;
  const yearStart = new Date(`${new Date().getFullYear()}-01-01T00:00:00+09:00`);
  const [open, closed, classes, yearAll] = await Promise.all([
    db.trial.findMany({ where: { status: { in: TRIAL_OPEN } }, include: { schoolClass: true }, orderBy: [{ scheduledAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }] }),
    db.trial.findMany({
      where: { status: { notIn: TRIAL_OPEN }, ...(sp.all ? {} : { updatedAt: { gte: new Date(Date.now() - 180 * 86400_000) } }) },
      include: { schoolClass: true, member: { select: { id: true } } },
      orderBy: { updatedAt: "desc" },
    }),
    db.schoolClass.findMany({ where: { active: true }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }] }),
    db.trial.groupBy({ by: ["status"], where: { createdAt: { gte: yearStart } }, _count: true }),
  ]);
  const n = (s: string) => yearAll.find((x) => x.status === s)?._count ?? 0;
  const total = yearAll.reduce((a, x) => a + x._count, 0);
  const decided = n("JOINED") + n("DECLINED");
  const rate = decided ? Math.round((n("JOINED") / decided) * 100) : null;
  const formUrl = `${appUrl()}/my/trial`;

  return (
    <>
      <PageHeader title="体験レッスン" />
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Stat label={`${new Date().getFullYear()}年の申込み`} value={`${total}件`} />
        <Stat label="対応中" value={`${open.length}件`} />
        <Stat label="入会" value={`${n("JOINED")}名`} />
        <Stat label="入会率（入会÷返事をもらった人）" value={rate == null ? "—" : `${rate}%`} />
      </div>

      <div className="card mb-6 p-4 text-sm">
        <p className="font-semibold">申込みフォーム（ホームページ・LINEのリッチメニューに貼るリンク）</p>
        <p className="mt-1 break-all rounded bg-slate-50 px-3 py-2 font-mono text-xs">{formUrl}</p>
        <p className="mt-1 text-xs text-slate-500">LINEで「体験」と送られたときも、このリンクを自動で返します。フォームから届いた申込みはここに「日程調整中」で並びます。</p>
      </div>

      <section className="card mb-6">
        <h2 className="border-b px-4 py-3 font-semibold">対応中（{open.length}件）</h2>
        {open.length === 0 ? <Empty>対応中の申込みはありません</Empty> : (
          <ul className="divide-y">
            {open.map((t) => {
              const opts = classes.filter((c) => c.target === t.target || c.id === t.classId);
              return (
                <li key={t.id} className="px-4 py-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Badge tone={TRIAL_STATUS[t.status].tone}>{TRIAL_STATUS[t.status].label}</Badge>
                    <span className="font-semibold">{t.lastName} {t.firstName}</span>
                    <span className="text-xs text-slate-500">{t.target === "JUNIOR" ? "ジュニア" : "成人"}{gradeLabel(t.birthDate) ? `・${gradeLabel(t.birthDate)}` : ""}</span>
                    {t.lineUserId && <Badge tone="green">LINE</Badge>}
                    {t.scheduledAt && <span className="text-sm font-medium text-brand-700">体験：{trialWhen(t.scheduledAt)}</span>}
                    <span className="ml-auto text-xs text-slate-400">{fmtDate(t.createdAt)} 申込み</span>
                  </div>
                  <p className="mb-2 text-xs text-slate-600">
                    {[t.guardianName && `保護者：${t.guardianName}`, t.phone && `☎ ${t.phone}`, t.email, t.experience && `経験：${t.experience}`, t.wish && `希望：${t.wish}`, t.source && `きっかけ：${t.source}`].filter(Boolean).join("　")}
                  </p>
                  <ActionForm action={updateTrial} className="grid gap-2 md:grid-cols-[10rem_minmax(12rem,1fr)_9rem_6.5rem_minmax(10rem,1fr)_auto] md:items-end [&>[role]]:col-span-full [&>[role]]:mb-0">
                    <input type="hidden" name="id" value={t.id} />
                    <label className="block"><span className="label">状態</span>
                      <select key={t.status} className="input py-1.5 text-sm" name="status" defaultValue={t.status}>
                        {Object.entries(TRIAL_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                      </select>
                    </label>
                    <label className="block"><span className="label">体験するクラス</span>
                      <select className="input py-1.5 text-sm" name="classId" defaultValue={t.classId ?? ""}>
                        <option value="">（未定）</option>
                        {opts.map((c) => <option key={c.id} value={c.id}>{WEEKDAYS[c.weekday]} {c.startTime} {c.name}</option>)}
                      </select>
                    </label>
                    <label className="block"><span className="label">日付</span><input className="input py-1.5 text-sm" type="date" name="date" defaultValue={t.scheduledAt ? jstDateKey(t.scheduledAt) : ""} /></label>
                    <label className="block"><span className="label">時刻</span><input className="input py-1.5 text-sm" type="time" name="time" defaultValue={t.scheduledAt ? fmtTime(t.scheduledAt) : ""} /></label>
                    <label className="block"><span className="label">メモ</span><input className="input py-1.5 text-sm" name="note" defaultValue={t.note ?? ""} /></label>
                    <span className="flex items-center gap-2">
                      {t.lineUserId && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="notify" />LINEで日程を送る</label>}
                      <Submit className="btn-primary btn-sm">保存</Submit>
                    </span>
                  </ActionForm>
                  <div className="mt-2 flex flex-wrap justify-end gap-3">
                    <ActionForm action={joinTrial} confirm={`${t.lastName} ${t.firstName}さんを会員に登録しますか？（このあと会員ページでクラスを登録します）`}>
                      <input type="hidden" name="id" value={t.id} />
                      <Submit className="btn-primary btn-sm">入会の手続きへ</Submit>
                    </ActionForm>
                    <ActionForm action={deleteTrial} confirm="この申込みを削除しますか？">
                      <input type="hidden" name="id" value={t.id} />
                      <Submit className="text-xs text-red-700 underline">削除</Submit>
                    </ActionForm>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <details className="card mb-6 p-4">
        <summary className="cursor-pointer font-semibold">電話・受付で受けた申込みを登録</summary>
        <ActionForm action={createTrial} resetOnSuccess className="mt-3 grid gap-3 md:grid-cols-4">
          <label className="block"><span className="label">姓</span><input className="input" name="lastName" required /></label>
          <label className="block"><span className="label">名</span><input className="input" name="firstName" required /></label>
          <label className="block"><span className="label">セイ</span><input className="input" name="lastKana" /></label>
          <label className="block"><span className="label">メイ</span><input className="input" name="firstKana" /></label>
          <label className="block"><span className="label">区分</span><select className="input" name="target"><option value="ADULT">成人</option><option value="JUNIOR">ジュニア</option></select></label>
          <label className="block"><span className="label">生年月日</span><input className="input" type="date" name="birthDate" /></label>
          <label className="block"><span className="label">保護者のお名前（ジュニア）</span><input className="input" name="guardianName" /></label>
          <label className="block"><span className="label">電話</span><input className="input" type="tel" name="phone" /></label>
          <label className="block md:col-span-2"><span className="label">テニスの経験</span><input className="input" name="experience" placeholder="例：初めて／中学で3年" /></label>
          <label className="block md:col-span-2"><span className="label">希望の曜日・時間</span><input className="input" name="wish" /></label>
          <label className="block md:col-span-2"><span className="label">知ったきっかけ</span><input className="input" name="source" placeholder="例：チラシ・知人の紹介・Instagram" /></label>
          <label className="block md:col-span-2"><span className="label">メモ</span><input className="input" name="note" /></label>
          <div className="md:col-span-4 flex justify-end"><Submit>登録</Submit></div>
        </ActionForm>
      </details>

      <section className="card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="font-semibold">これまでの申込み{sp.all ? "（すべて）" : "（半年以内）"}</h2>
          <Link className="text-xs text-brand-700 underline" href={sp.all ? "/trials" : "/trials?all=1"}>{sp.all ? "半年以内だけ" : "すべて見る"}</Link>
        </div>
        {closed.length === 0 ? <Empty>まだありません</Empty> : (
          <ul className="divide-y text-sm">
            {closed.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                <Badge tone={TRIAL_STATUS[t.status].tone}>{TRIAL_STATUS[t.status].label}</Badge>
                {t.member ? <Link className="font-medium text-brand-700 hover:underline" href={`/members/${t.member.id}`}>{t.lastName} {t.firstName}</Link> : <span className="font-medium">{t.lastName} {t.firstName}</span>}
                <span className="text-xs text-slate-500">{t.target === "JUNIOR" ? "ジュニア" : "成人"}{t.scheduledAt ? `・体験 ${fmtDate(t.scheduledAt)}` : ""}{t.schoolClass ? `・${t.schoolClass.name}` : ""}{t.source ? `・${t.source}` : ""}</span>
                <ActionForm action={updateTrial} className="ml-auto flex items-center gap-2">
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="classId" value={t.classId ?? ""} />
                  <input type="hidden" name="date" value={t.scheduledAt ? jstDateKey(t.scheduledAt) : ""} />
                  <input type="hidden" name="time" value={t.scheduledAt ? fmtTime(t.scheduledAt) : ""} />
                  <input type="hidden" name="note" value={t.note ?? ""} />
                  <select key={t.status} className="input py-1 text-xs" name="status" defaultValue={t.status}>
                    {Object.entries(TRIAL_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                  <Submit className="btn-secondary btn-sm">変更</Submit>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card px-4 py-3">
      <span className="block text-xs text-slate-500">{label}</span>
      <span className="block text-xl font-bold">{value}</span>
    </div>
  );
}
