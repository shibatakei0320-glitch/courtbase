import { ActionForm, Submit } from "@/components/ActionForm";
import { db } from "@/lib/db";
import { BRAND } from "@/lib/brand";
import { applyTrial } from "./actions";
import { ui } from "../ui";

export const metadata = { title: "体験レッスンのお申込み" };

const input = "mt-1 block w-full rounded-xl border border-[#1A2420]/20 bg-white px-4 py-3 text-base focus:border-[#0B6B4F] focus:outline-none focus:ring-2 focus:ring-[#0B6B4F]/20";

export default async function TrialForm({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const sp = await searchParams;
  const s = await db.setting.findUnique({ where: { id: 1 } });
  const name = s?.facilityName ?? BRAND;
  if (sp.sent) {
    return (
      <section className={`${ui.card} space-y-3`}>
        <h1 className="text-xl font-bold">お申込みありがとうございます</h1>
        <p className="leading-relaxed">体験レッスンのお申込みを受け付けました。スクールから日程のご連絡をいたしますので、少しお待ちください。</p>
        <p className="text-sm text-[#5B6661]">当日は動きやすい服装・運動靴・飲み物をお持ちください。ラケットはお貸しします。</p>
      </section>
    );
  }
  return (
    <div className="space-y-5">
      <div className="px-1">
        <h1 className="text-xl font-bold">体験レッスンのお申込み</h1>
        <p className="mt-1 text-sm text-[#5B6661]">{name}の体験レッスンです。入力いただいた内容を見て、スクールから日程をご連絡します。</p>
      </div>
      <ActionForm action={applyTrial} className={`${ui.card} space-y-4`}>
        <fieldset>
          <legend className="text-sm font-bold">体験される方</legend>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <label className="block text-sm">姓<input className={input} name="lastName" required autoComplete="family-name" /></label>
            <label className="block text-sm">名<input className={input} name="firstName" required autoComplete="given-name" /></label>
            <label className="block text-sm">セイ<input className={input} name="lastKana" /></label>
            <label className="block text-sm">メイ<input className={input} name="firstKana" /></label>
          </div>
        </fieldset>
        <label className="block text-sm font-bold">区分
          <select className={input} name="target" defaultValue="ADULT"><option value="ADULT">一般（高校生以上）</option><option value="JUNIOR">ジュニア（小・中学生など）</option></select>
        </label>
        <label className="block text-sm font-bold">生年月日<span className="ml-1 font-normal text-[#5B6661]">（ジュニアの方はクラス分けに使います）</span><input className={input} type="date" name="birthDate" /></label>
        <label className="block text-sm font-bold">保護者の方のお名前<span className="ml-1 font-normal text-[#5B6661]">（ジュニアの方）</span><input className={input} name="guardianName" /></label>
        <label className="block text-sm font-bold">電話番号<input className={input} type="tel" name="phone" autoComplete="tel" /></label>
        <label className="block text-sm font-bold">メールアドレス<span className="ml-1 font-normal text-[#5B6661]">（任意）</span><input className={input} type="email" name="email" autoComplete="email" /></label>
        <label className="block text-sm font-bold">テニスの経験<input className={input} name="experience" placeholder="例：初めて／学生時代に3年" /></label>
        <label className="block text-sm font-bold">ご希望の曜日・時間帯<textarea className={input} name="wish" rows={2} placeholder="例：火曜か木曜の夕方" /></label>
        <label className="block text-sm font-bold">スクールを知ったきっかけ<span className="ml-1 font-normal text-[#5B6661]">（任意）</span><input className={input} name="source" placeholder="例：ホームページ・知人の紹介・Instagram" /></label>
        <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
        <Submit className={ui.primary}>申し込む</Submit>
      </ActionForm>
    </div>
  );
}
