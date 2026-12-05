import Link from "next/link";
import { notFound } from "next/navigation";
import { TuitionReceipt } from "@/components/TuitionReceipt";
import { db } from "@/lib/db";
import { familyOf } from "@/lib/family";
import { requireMember } from "@/lib/member-auth";
import { PrintButton } from "../../../receipt/[id]/PrintButton";

export const metadata = { title: "月謝の領収書" };

export default async function MemberTuitionReceipt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ name?: string }> }) {
  const me = await requireMember();
  const { id } = await params;
  const sp = await searchParams;
  const fam = await familyOf(me);
  const [inv, setting] = await Promise.all([db.invoice.findFirst({ where: { id, memberId: { in: fam.map((m) => m.id) }, status: "PAID" }, include: { member: true } }), db.setting.findUnique({ where: { id: 1 } })]);
  if (!inv) notFound();
  const pay = inv.paymentId ? await db.payment.findUnique({ where: { id: inv.paymentId } }) : null;
  const to = (sp.name ?? `${me.lastName} ${me.firstName}`).slice(0, 40);
  return (
    <div className="space-y-6 pt-2 print:pt-0">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1 print:hidden">
        <Link href="/my/school#tuition" className="text-sm text-[#1A2420]/55 hover:text-[#1A2420]">← レッスン予定・月謝へ</Link>
        <form className="flex items-end gap-2 text-xs">
          <label className="text-[#1A2420]/60">宛名<input name="name" defaultValue={to} className="ml-2 border-0 border-b border-[#1A2420]/25 bg-transparent px-0 py-1 text-sm focus:border-[#0B6B4F] focus:outline-none focus:ring-0" /></label>
          <button className="rounded-lg border border-[#1A2420]/20 px-3 py-1.5">変更</button>
        </form>
      </div>
      <TuitionReceipt inv={inv} member={inv.member} setting={setting} to={to} method={pay?.method} />
      <div className="print:hidden"><PrintButton /></div>
    </div>
  );
}
