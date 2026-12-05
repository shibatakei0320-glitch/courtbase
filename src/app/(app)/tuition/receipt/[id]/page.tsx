import Link from "next/link";
import { notFound } from "next/navigation";
import { TuitionReceipt } from "@/components/TuitionReceipt";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { PrintButton } from "@/app/my/receipt/[id]/PrintButton";

export const metadata = { title: "領収書" };

export default async function AdminReceipt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ name?: string }> }) {
  await requireStaff();
  const { id } = await params;
  const sp = await searchParams;
  const [inv, setting] = await Promise.all([db.invoice.findUnique({ where: { id }, include: { member: { include: { guardian: true } } } }), db.setting.findUnique({ where: { id: 1 } })]);
  if (!inv || inv.status !== "PAID") notFound();
  const pay = inv.paymentId ? await db.payment.findUnique({ where: { id: inv.paymentId } }) : null;
  const g = inv.member.guardian;
  const to = (sp.name ?? (g ? `${g.lastName} ${g.firstName}` : `${inv.member.lastName} ${inv.member.firstName}`)).slice(0, 40);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <Link href={`/tuition?month=${inv.month}`} className="text-sm text-slate-500 hover:text-slate-900">← 月謝へ</Link>
        <form className="flex items-end gap-2 text-sm"><label>宛名<input name="name" defaultValue={to} className="input ml-2 inline-block w-56 py-1" /></label><button className="btn-secondary btn-sm">変更</button></form>
      </div>
      <TuitionReceipt inv={inv} member={inv.member} setting={setting} to={to} method={pay?.method} />
      <div className="mx-auto max-w-2xl print:hidden"><PrintButton /></div>
    </div>
  );
}
