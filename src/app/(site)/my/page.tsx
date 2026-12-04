import Link from "next/link";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Alert, Card, PageTitle } from "@/components/site/ui";
import { db } from "@/lib/db";
import { requireMember } from "@/lib/member-auth";
import { stripeEnabled } from "@/lib/stripe";
import { PAY_STATUS, RES_STATUS, fmtDate, fmtDateTime, fmtTime, yen } from "@/lib/format";
import { PASSWORD_RULE } from "@/lib/password";
import {
  changeMemberPassword, issueLineCode, memberCancel, memberLogout, openBillingPortal, payReservation, resendVerify, unlinkLine, updateProfile,
} from "../actions";

export const metadata = { title: "マイページ" };

const SUB_STATUS: Record<string, string> = { active: "有効", trialing: "お試し中", past_due: "支払い遅延", canceled: "解約済み", unpaid: "未払い", incomplete: "手続き中" };

export default async function MyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireMember();
  const sp = await searchParams;
  const now = new Date();
  const [upcoming, history, setting] = await Promise.all([
    db.reservation.findMany({ where: { memberId: m.id, status: "RESERVED", slot: { endsAt: { gte: now } } }, include: { slot: { include: { court: true } } }, orderBy: { slot: { startsAt: "asc" } } }),
    db.reservation.findMany({ where: { memberId: m.id, OR: [{ status: { not: "RESERVED" } }, { slot: { endsAt: { lt: now } } }] }, include: { slot: true }, orderBy: { slot: { startsAt: "desc" } }, take: 10 }),
    db.setting.findUnique({ where: { id: 1 } }),
  ]);
  const deadlineH = setting?.cancelDeadlineHours ?? 24;
  const online = stripeEnabled();
  const lineReady = !!process.env.LINE_CHANNEL_ACCESS_TOKEN;
  return (
    <>
      <PageTitle eyebrow="MY PAGE" title={`${m.lastName} ${m.firstName} 様`} lead={`会員番号 ${String(m.memberNo).padStart(6, "0")}`} />
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {sp.welcome && <Alert tone="ok">会員登録が完了しました。スケジュールから予約してみましょう。</Alert>}
        {sp.booked && <Alert tone="ok">予約が完了しました。確認のお知らせをお送りしました。</Alert>}
        {sp.canceled && <Alert tone="ok">予約をキャンセルしました。{sp.canceled.startsWith("t") && `チケット${sp.canceled.slice(1)}枚を返却しました。`}{sp.canceled === "refund" && "お支払い済みの料金は施設より返金いたします。"}</Alert>}
        {sp.paid && <Alert tone="ok">お支払いを受け付けました。反映まで数秒かかる場合があります。</Alert>}
        {sp.reset && <Alert tone="ok">パスワードを設定しました。</Alert>}
        {sp.sub === "exists" && <Alert>既に月額プランをご契約中です。変更・解約は「お支払い管理」から行えます。</Alert>}
        {sp.pay === "disabled" && <Alert>現在オンライン決済は準備中です。当日受付でお支払いください。</Alert>}
        {m.email && !m.emailVerifiedAt && (
          <Alert>
            メールアドレスの確認が済んでいません。届いたメールのURLを開いてください。
            <ActionForm action={resendVerify} className="mt-2"><Submit className="btn-ghost btn-sm">確認メールを再送</Submit></ActionForm>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <p className="text-xs font-bold text-slate-500">ご契約プラン</p>
            <p className="mt-1 text-lg font-black text-brand-950">{m.plan?.name ?? "なし（都度払い）"}</p>
            {m.subscriptionStatus && <p className="mt-1 text-xs text-slate-500">月額: {SUB_STATUS[m.subscriptionStatus] ?? m.subscriptionStatus}{m.currentPeriodEnd && `・次回 ${fmtDate(m.currentPeriodEnd)}`}</p>}
            <Link href="/plans" className="mt-3 inline-block text-sm font-bold text-brand-600 hover:underline">プランを見る →</Link>
          </Card>
          <Card>
            <p className="text-xs font-bold text-slate-500">チケット残数</p>
            <p className="mt-1 font-display text-3xl font-extrabold text-brand-950">{m.tickets}<span className="text-sm font-medium text-slate-500"> 枚</span></p>
          </Card>
          <Card>
            <p className="text-xs font-bold text-slate-500">お支払い管理</p>
            {online && m.stripeCustomerId ? (
              <form action={openBillingPortal}><button className="btn-ghost btn-sm mt-3">カード変更・月額の解約</button></form>
            ) : <p className="mt-2 text-sm text-slate-500">オンライン決済の履歴はありません</p>}
          </Card>
        </div>

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-black text-brand-950">予約中</h2>
            <Link href="/schedule" className="btn-ball btn-sm px-4">＋ 新しく予約</Link>
          </div>
          {upcoming.length === 0 ? <p className="text-sm text-slate-500">予約はありません。</p> : (
            <ul className="divide-y">
              {upcoming.map((r) => {
                const canCancel = r.slot.startsAt.getTime() - deadlineH * 3600_000 >= now.getTime();
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{r.slot.title}</p>
                      <p className="text-sm text-slate-500">{fmtDateTime(r.slot.startsAt)}–{fmtTime(r.slot.endsAt)}・{r.slot.court.name}</p>
                      <p className="text-xs text-slate-500">
                        {r.ticketsUsed > 0 ? `チケット${r.ticketsUsed}枚使用` : r.payStatus === "UNPAID" ? <span className="font-bold text-amber-700">未払い {yen(r.amountDue)}</span> : r.payStatus === "PAID" ? "お支払い済み" : "料金なし"}
                      </p>
                    </div>
                    {r.payStatus === "UNPAID" && online && (
                      <form action={payReservation}><input type="hidden" name="id" value={r.id} /><button className="btn-navy btn-sm px-4">オンラインで支払う</button></form>
                    )}
                    {canCancel ? (
                      <ActionForm action={memberCancel} confirm="この予約をキャンセルしますか？">
                        <input type="hidden" name="id" value={r.id} />
                        <Submit className="btn-ghost btn-sm px-4">キャンセル</Submit>
                      </ActionForm>
                    ) : <span className="text-xs text-slate-400">キャンセル期限を過ぎました</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {history.length > 0 && (
          <Card>
            <h2 className="mb-3 text-lg font-black text-brand-950">これまでの予約</h2>
            <ul className="divide-y text-sm">
              {history.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 py-2">
                  <span className="truncate">{fmtDateTime(r.slot.startsAt)} {r.slot.title}</span>
                  <span className="shrink-0 text-slate-500">{RES_STATUS[r.status]}{r.payStatus === "REFUND_PENDING" ? `・${PAY_STATUS.REFUND_PENDING}` : ""}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="mb-4 text-lg font-black text-brand-950">登録情報・お知らせ設定</h2>
            <ActionForm action={updateProfile} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="label">姓</span><input className="input" name="lastName" defaultValue={m.lastName} required /></label>
                <label className="block"><span className="label">名</span><input className="input" name="firstName" defaultValue={m.firstName} required /></label>
                <label className="block"><span className="label">セイ</span><input className="input" name="lastKana" defaultValue={m.lastKana ?? ""} /></label>
                <label className="block"><span className="label">メイ</span><input className="input" name="firstKana" defaultValue={m.firstKana ?? ""} /></label>
              </div>
              <label className="block"><span className="label">電話番号</span><input className="input" name="phone" defaultValue={m.phone ?? ""} /></label>
              <p className="text-xs text-slate-500">メールアドレス: {m.email}（変更は受付へお申し出ください）</p>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notifyEmail" defaultChecked={m.notifyEmail} />予約・リマインドをメールで受け取る</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notifyLine" defaultChecked={m.notifyLine} />予約・リマインドをLINEで受け取る</label>
              <Submit className="btn-navy px-6">保存</Submit>
            </ActionForm>
          </Card>
          <div className="space-y-6">
            <Card>
              <h2 className="mb-2 text-lg font-black text-brand-950">LINE連携</h2>
              {m.lineUserId ? (
                <>
                  <p className="text-sm text-slate-600">LINEと連携済みです。予約やリマインドがLINEに届きます。</p>
                  <ActionForm action={unlinkLine} className="mt-3"><Submit className="btn-ghost btn-sm">連携を解除</Submit></ActionForm>
                </>
              ) : lineReady ? (
                <>
                  <p className="text-sm text-slate-600">公式LINEを友だち追加し、下のボタンで表示される6桁のコードをトークで送信してください（30分有効）。</p>
                  {process.env.NEXT_PUBLIC_LINE_ADD_URL && <a href={process.env.NEXT_PUBLIC_LINE_ADD_URL} target="_blank" rel="noreferrer" className="btn mt-3 rounded-full bg-[#06C755] font-bold text-white">友だち追加</a>}
                  <ActionForm action={issueLineCode} className="mt-3"><Submit className="btn-navy btn-sm px-4">連携コードを表示</Submit></ActionForm>
                </>
              ) : <p className="text-sm text-slate-500">LINE連携は準備中です。</p>}
            </Card>
            <Card>
              <h2 className="mb-4 text-lg font-black text-brand-950">パスワード変更</h2>
              <ActionForm action={changeMemberPassword} className="space-y-3" resetOnSuccess>
                <label className="block"><span className="label">現在のパスワード</span><input className="input" type="password" name="current" autoComplete="current-password" required /></label>
                <label className="block"><span className="label">新しいパスワード</span><input className="input" type="password" name="password" autoComplete="new-password" minLength={8} required /><span className="mt-1 block text-xs text-slate-500">{PASSWORD_RULE}</span></label>
                <label className="block"><span className="label">確認用</span><input className="input" type="password" name="confirm" autoComplete="new-password" required /></label>
                <Submit className="btn-navy px-6">変更する</Submit>
              </ActionForm>
            </Card>
            <form action={memberLogout}><button className="btn-ghost w-full">ログアウト</button></form>
          </div>
        </div>
      </div>
    </>
  );
}
