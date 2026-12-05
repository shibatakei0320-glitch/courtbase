import { BRAND, SCHOOL } from "@/lib/brand";
import { ActionForm, Submit } from "@/components/ActionForm";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { saveSettings } from "./actions";
import { saveLine, testLine } from "./line-actions";
import { appUrl } from "@/lib/url";
import { defaultPrivacy, defaultTerms } from "@/lib/legal";
import { LEVEL_RULE } from "@/lib/school";

export const metadata = { title: "施設設定" };

export default async function SettingsPage() {
  await requireStaff(["OWNER"]);
  const found = await db.setting.findUnique({ where: { id: 1 } });
  const s = found ?? { facilityName: BRAND, openHour: 7, closeHour: 23, cancelDeadlineHours: 24, sessionHours: 12, contactEmail: null, facilityMode: false, absenceDeadlineHours: 0, makeupValidDays: 60, makeupLevelRule: "SAME_OR_LOWER", makeupCrossCourse: true, coolMonths: 3, lessonsPerCool: 12, admissionFee: 0, leaveFee: 0, prorateMidMonth: true, debitConsignorCode: null, debitConsignorName: null, debitBankCode: "0170", debitBankName: "ﾔﾏｸﾞﾁ", debitBranchCode: null, debitBranchName: null, debitAccountType: 1, debitAccountNo: null, debitDay: 27, stringNotify: true, legalSeller: null, legalManager: null, legalAddress: null, legalPhone: null, legalEmail: null, legalNotes: null, termsText: null, privacyText: null };
  return (
    <>
      <PageHeader title="施設設定" />
      {SCHOOL && <LinePanel s={found} />}
      <div className="card max-w-2xl p-6">
        <ActionForm action={saveSettings} className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:col-span-2">
            <input type="checkbox" name="facilityMode" defaultChecked={s.facilityMode} className="mt-1 h-4 w-4" />
            <span>
              <span className="block text-sm font-semibold">施設の予約・入退場（QR）を使う</span>
              <span className="mt-1 block text-xs text-slate-500">オンにすると、会員ページに「コートを予約」「会員証（QRコード）」が、管理画面に「入退場（QR）」が表示されます。施設がない間はオフにしておくと、会員ページは大会・イベントなどの申込みだけになります。</span>
            </span>
          </label>
          <label className="block sm:col-span-2"><span className="label">施設名</span><input className="input" name="facilityName" defaultValue={s.facilityName} /></label>
          <label className="block"><span className="label">営業開始(時)</span><input className="input" type="number" name="openHour" min={0} max={23} defaultValue={s.openHour} /></label>
          <label className="block"><span className="label">営業終了(時)</span><input className="input" type="number" name="closeHour" min={1} max={24} defaultValue={s.closeHour} /></label>
          <label className="block"><span className="label">会員のキャンセル期限（開始の何時間前まで）</span><input className="input" type="number" name="cancelDeadlineHours" min={0} max={720} defaultValue={s.cancelDeadlineHours} /><span className="mt-1 block text-xs text-slate-500">期限内なら会員がマイページからキャンセルでき、カード払いは全額返金されます</span></label>
          <label className="block"><span className="label">ログイン有効時間（時間）</span><input className="input" type="number" name="sessionHours" min={1} max={720} defaultValue={s.sessionHours} /></label>
          <label className="block sm:col-span-2"><span className="label">問い合わせ先メール</span><input className="input" type="email" name="contactEmail" defaultValue={s.contactEmail ?? ""} /></label>
          {SCHOOL && (
            <>
          <div className="mt-4 border-t pt-6 sm:col-span-2">
            <h2 className="font-semibold">スクール（欠席・振替）</h2>
            <p className="mt-1 text-xs text-slate-500">クラス在籍者が会員ページから欠席連絡すると、振替の権利が1回分付きます。権利を使って、空きのある別の回を予約できます。</p>
          </div>
          <label className="block"><span className="label">欠席連絡の期限（開始の何時間前まで）</span><input className="input" type="number" name="absenceDeadlineHours" min={0} max={168} defaultValue={s.absenceDeadlineHours} /><span className="mt-1 block text-xs text-slate-500">0 なら開始時刻まで。期限後の欠席は振替なし（スタッフは期限後も受付可）</span></label>
          <label className="block"><span className="label">振替の有効期限（欠席した日から何日）</span><input className="input" type="number" name="makeupValidDays" min={0} max={365} defaultValue={s.makeupValidDays} /><span className="mt-1 block text-xs text-slate-500">0 なら期限なし（在籍中は有効、退会で失効）</span></label>
          <label className="block sm:col-span-2"><span className="label">振替できるレベル</span>
            <select className="input" name="makeupLevelRule" defaultValue={s.makeupLevelRule}>
              {Object.entries(LEVEL_RULE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="makeupCrossCourse" defaultChecked={s.makeupCrossCourse} />成人は、エンジョイ・アカデミーのコースをまたいで振替できる（ジュニアは同じコースのみ）</label>
          <label className="block"><span className="label">クール制（何か月で1クール）</span>
            <select className="input" name="coolMonths" defaultValue={String(s.coolMonths)}><option value="3">3か月（4–6月・7–9月・10–12月・1–3月）</option><option value="6">6か月</option><option value="1">1か月</option><option value="0">クール制なし</option></select>
            <span className="mt-1 block text-xs text-slate-500">退会はクールの終わり。回の作成もクール単位で行えます</span>
          </label>
          <label className="block"><span className="label">1クールのレッスン回数</span><input className="input" type="number" name="lessonsPerCool" min={1} max={52} defaultValue={s.lessonsPerCool} /></label>
          <div className="mt-4 border-t pt-6 sm:col-span-2">
            <h2 className="font-semibold">月謝</h2>
            <p className="mt-1 text-xs text-slate-500">クラスごとの月謝は、クラスの設定で月額プランを選びます。</p>
          </div>
          <label className="block"><span className="label">入会金（円）</span><input className="input" type="number" min={0} name="admissionFee" defaultValue={s.admissionFee} /><span className="mt-1 block text-xs text-slate-500">初めての月謝に加算。0なら請求しません</span></label>
          <label className="block"><span className="label">休会費（円／月）</span><input className="input" type="number" min={0} name="leaveFee" defaultValue={s.leaveFee} /></label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="prorateMidMonth" defaultChecked={s.prorateMidMonth} />月の途中の入会・退会・クラス変更は、その月のレッスン回数で按分する（オフなら満額）</label>
          <div className="mt-4 border-t pt-6 sm:col-span-2">
            <h2 className="font-semibold">口座振替（月謝の引き落とし）</h2>
            <p className="mt-1 text-xs text-slate-500">銀行と口座振替の契約をしたときに通知される情報です。名前はカナで入力してください（半角カナに変換して保存します）。</p>
          </div>
          <label className="block"><span className="label">委託者コード（10桁）</span><input className="input" name="debitConsignorCode" inputMode="numeric" defaultValue={s.debitConsignorCode ?? ""} /></label>
          <label className="block"><span className="label">委託者名（カナ）</span><input className="input" name="debitConsignorName" defaultValue={s.debitConsignorName ?? ""} placeholder="ﾌｵ-ﾃｲｴｲﾄｹ- ﾃﾆｽｽｸ-ﾙ" /></label>
          <label className="block"><span className="label">取引銀行コード・名（カナ）</span><span className="flex gap-2"><input className="input w-24" name="debitBankCode" defaultValue={s.debitBankCode} /><input className="input" name="debitBankName" defaultValue={s.debitBankName} /></span></label>
          <label className="block"><span className="label">取引支店コード・名（カナ）</span><span className="flex gap-2"><input className="input w-24" name="debitBranchCode" defaultValue={s.debitBranchCode ?? ""} /><input className="input" name="debitBranchName" defaultValue={s.debitBranchName ?? ""} /></span></label>
          <label className="block"><span className="label">入金口座</span><span className="flex gap-2"><select className="input w-28" name="debitAccountType" defaultValue={String(s.debitAccountType)}><option value="1">普通</option><option value="2">当座</option></select><input className="input" name="debitAccountNo" inputMode="numeric" defaultValue={s.debitAccountNo ?? ""} placeholder="口座番号" /></span></label>
          <label className="block"><span className="label">引落日（毎月）</span><input className="input" type="number" name="debitDay" min={1} max={31} defaultValue={s.debitDay} /><span className="mt-1 block text-xs text-slate-500">土日祝の場合の扱いは銀行の規則に従います</span></label>
          <div className="mt-4 border-t pt-6 sm:col-span-2"><h2 className="font-semibold">ガット張替</h2></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="stringNotify" defaultChecked={s.stringNotify} />仕上がったらお客さまにLINEで知らせる</label>
            </>
          )}
          <div className="mt-4 border-t pt-6 sm:col-span-2">
            <h2 className="font-semibold">特定商取引法に基づく表記</h2>
            <p className="mt-1 text-xs text-slate-500">カード決済の本番利用に必要です。空欄の項目は「請求があった場合には遅滞なく開示いたします」と表示されます（個人事業の場合に認められている書き方です）。<a className="text-brand-700 underline" href="/my/legal/tokushoho" target="_blank">表示を確認</a></p>
          </div>
          <label className="block"><span className="label">販売事業者（屋号・法人名）</span><input className="input" name="legalSeller" defaultValue={s.legalSeller ?? ""} placeholder={s.facilityName} /></label>
          <label className="block"><span className="label">運営責任者</span><input className="input" name="legalManager" defaultValue={s.legalManager ?? ""} /></label>
          <label className="block sm:col-span-2"><span className="label">所在地</span><input className="input" name="legalAddress" defaultValue={s.legalAddress ?? ""} /></label>
          <label className="block"><span className="label">電話番号</span><input className="input" name="legalPhone" defaultValue={s.legalPhone ?? ""} /></label>
          <label className="block"><span className="label">メールアドレス</span><input className="input" type="email" name="legalEmail" defaultValue={s.legalEmail ?? ""} /></label>
          <label className="block sm:col-span-2"><span className="label">キャンセル・返金の条件</span><textarea className="input" name="legalNotes" rows={3} defaultValue={s.legalNotes ?? ""} placeholder="空欄なら既定の文面（キャンセル期限までは全額返金、施設都合の中止も全額返金）" /></label>
          <div className="mt-4 border-t pt-6 sm:col-span-2">
            <h2 className="font-semibold">利用規約・プライバシーポリシー</h2>
            <p className="mt-1 text-xs text-slate-500">ひな形の文面が入っています。施設の運用に合わせて書き換えてください（専門家の確認をおすすめします）。<a className="text-brand-700 underline" href="/my/legal/terms" target="_blank">利用規約</a>・<a className="text-brand-700 underline" href="/my/legal/privacy" target="_blank">プライバシーポリシー</a></p>
          </div>
          <label className="block sm:col-span-2"><span className="label">利用規約</span><textarea className="input font-mono text-xs" name="termsText" rows={10} defaultValue={s.termsText ?? defaultTerms(s.facilityName, s.cancelDeadlineHours)} /></label>
          <label className="block sm:col-span-2"><span className="label">プライバシーポリシー</span><textarea className="input font-mono text-xs" name="privacyText" rows={10} defaultValue={s.privacyText ?? defaultPrivacy(s.facilityName)} /></label>
          <div className="sm:col-span-2"><Submit>保存</Submit></div>
        </ActionForm>
      </div>
    </>
  );
}

type LineFields = { lineMessagingToken: string | null; lineMessagingSecret: string | null; lineLoginChannelId: string | null; lineLoginSecret: string | null } | null;

/** LINE連携（公式アカウントの合鍵）。値そのものは表示せず、入っているかどうかと末尾だけ見せる */
function LinePanel({ s }: { s: LineFields }) {
  const env = { token: !!process.env.LINE_MESSAGING_TOKEN, secret: !!process.env.LINE_MESSAGING_SECRET, loginId: !!process.env.LINE_CHANNEL_ID, loginSecret: !!process.env.LINE_CHANNEL_SECRET };
  const mark = (v: string | null | undefined, fromEnv: boolean) => (v ? `入力済み（…${v.slice(-4)}）` : fromEnv ? "Vercelの設定を使用中" : "未入力");
  const url = appUrl();
  const fields = [
    { name: "token", label: "チャネルアクセストークン（長期）", where: "Messaging API チャネル →「Messaging API設定」の一番下", v: s?.lineMessagingToken, env: env.token },
    { name: "secret", label: "チャネルシークレット", where: "Messaging API チャネル →「チャネル基本設定」", v: s?.lineMessagingSecret, env: env.secret },
    { name: "loginId", label: "LINEログインのチャネルID（任意）", where: "LINEログイン チャネル →「チャネル基本設定」", v: s?.lineLoginChannelId, env: env.loginId },
    { name: "loginSecret", label: "LINEログインのチャネルシークレット（任意）", where: "LINEログイン チャネル →「チャネル基本設定」", v: s?.lineLoginSecret, env: env.loginSecret },
  ];
  return (
    <div className="card mb-6 max-w-2xl border-emerald-300 p-6">
      <h2 className="text-lg font-semibold">LINE連携（公式LINE）</h2>
      <p className="mt-1 text-sm text-slate-600">公式LINEとこのシステムをつなぐための「合鍵」を2つ入れる場所です。入れて「保存してつなぐ」を押すと、あとは自動でつながり、トーク画面の下に「欠席連絡・振替予約・予定確認・体験申込」のボタンも出ます。</p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li>パソコンで <b>developers.line.biz</b> を開き、公式LINEの管理に使っているアカウントでログイン → 公式アカウントの名前（Messaging API）を開く</li>
        <li>「チャネル基本設定」の <b>チャネルシークレット</b>、「Messaging API設定」の一番下の <b>チャネルアクセストークン</b>（なければ「発行」）をコピーして、下に貼る</li>
        <li>同じ「Messaging API設定」の <b>Webhookの利用</b> をオンにする（これだけは LINE 側で押す必要があります）</li>
      </ol>
      <ActionForm action={saveLine} className="mt-4 space-y-3">
        {fields.map((f) => (
          <label key={f.name} className="block">
            <span className="label">{f.label}<span className="ml-2 text-xs font-normal text-slate-500">{mark(f.v, f.env)}</span></span>
            <input className="input font-mono text-xs" name={f.name} type="password" autoComplete="off" placeholder={f.v ? "変えるときだけ入力" : "ここに貼り付け"} />
            <span className="mt-0.5 flex items-center justify-between text-xs text-slate-500">
              <span>{f.where}</span>
              {f.v && <span className="flex items-center gap-1"><input type="checkbox" name={`clear_${f.name}`} />消す</span>}
            </span>
          </label>
        ))}
        <p className="rounded bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Webhook URL（自動で登録します）：<span className="font-mono">{url}/api/line/webhook</span><br />
          LINEログインのコールバックURL：<span className="font-mono">{url}/api/line/callback</span>
        </p>
        <Submit>保存してつなぐ</Submit>
      </ActionForm>
      <ActionForm action={testLine} className="mt-3">
        <Submit className="btn-secondary btn-sm">接続テスト</Submit>
      </ActionForm>
    </div>
  );
}
