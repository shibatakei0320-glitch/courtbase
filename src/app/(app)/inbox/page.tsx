import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { lineWebhookConfigured } from "@/lib/line-message";
import { appUrl } from "@/lib/url";
import { AutoRefresh } from "./AutoRefresh";
import { ContactList, FILTERS, type Filter } from "./ContactList";

export const metadata = { title: "LINE受信箱" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  await requireStaff();
  const sp = await searchParams;
  const f: Filter = sp.f && sp.f in FILTERS ? (sp.f as Filter) : "open";
  return (
    <>
      <PageHeader title="LINE受信箱" />
      <AutoRefresh />
      {!(await lineWebhookConfigured()) && <Setup />}
      <div className="grid gap-6 lg:grid-cols-3">
        <ContactList f={f} q={sp.q} />
        <div className="card hidden p-8 text-sm leading-relaxed text-slate-500 lg:col-span-2 lg:block">
          <p className="font-semibold text-slate-700">左の一覧から会話を選んでください。</p>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li>会員がトーク画面のボタン（欠席連絡・振替予約・予定確認）で手続きしたものは自動で処理され、ここに履歴だけが残ります。</li>
            <li>自由に書かれたメッセージは「要対応」になります。返信すると対応済みになります。</li>
            <li>予約確定・欠席受付・休講などのお知らせも、送った内容がすべて会話に残ります。</li>
          </ul>
        </div>
      </div>
    </>
  );
}

function Setup() {
  return (
    <div className="card mb-6 border-amber-300 bg-amber-50 p-5 text-sm leading-relaxed text-amber-900">
      <p className="font-semibold">LINE公式アカウントとの連携が未設定です</p>
      <p className="mt-1">オーナーのアカウントで <a className="font-semibold underline" href="/settings">施設設定 → LINE連携</a> を開き、公式LINEの「チャネルアクセストークン」と「チャネルシークレット」を貼って「保存してつなぐ」を押してください。受け取り先（Webhook URL：<code className="break-all">{appUrl()}/api/line/webhook</code>）は自動で登録します。</p>
      <p className="mt-1">そのあと、LINE Official Account Manager のリッチメニューで、ボタンのアクションを「テキスト」にして「欠席連絡」「振替予約」「予定確認」「体験」を送るように設定すると、会員がボタンから手続きできます。</p>
    </div>
  );
}
