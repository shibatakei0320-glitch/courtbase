import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Alert, Card, PageTitle } from "@/components/site/ui";
import { db } from "@/lib/db";
import { getCurrentMember } from "@/lib/member-auth";
import { SLOT_KIND, fmtDateTime, fmtTime, yen } from "@/lib/format";
import { memberBook } from "../../actions";

export default async function SlotDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [slot, member, setting] = await Promise.all([
    db.slot.findUnique({ where: { id }, include: { court: true, program: true, instructor: { select: { name: true } }, _count: { select: { reservations: { where: { status: { in: ["RESERVED", "ATTENDED"] } } } } } } }),
    getCurrentMember(),
    db.setting.findUnique({ where: { id: 1 } }),
  ]);
  if (!slot) notFound();
  const left = slot.capacity - slot._count.reservations;
  const mine = member ? await db.reservation.findFirst({ where: { slotId: id, memberId: member.id, status: { in: ["RESERVED", "ATTENDED"] } } }) : null;
  const closed = slot.status !== "OPEN" || slot.startsAt <= new Date();
  const monthly = member?.plan?.kind === "MONTHLY";
  const payNote = !member ? null : monthly ? "月額会員のため追加料金はかかりません" : slot.ticketCost > 0 && member.tickets >= slot.ticketCost ? `チケットを${slot.ticketCost}枚使用します（残り${member.tickets}枚）` : slot.price > 0 ? `参加費 ${yen(slot.price)}（予約後にオンライン決済、または当日受付でお支払い）` : "参加費は無料です";
  return (
    <>
      <PageTitle eyebrow="RESERVE" title={slot.title} />
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <dl className="grid gap-y-4 text-sm sm:grid-cols-[7rem_1fr]">
            <dt className="font-bold text-brand-900">日時</dt><dd>{fmtDateTime(slot.startsAt)} – {fmtTime(slot.endsAt)}</dd>
            <dt className="font-bold text-brand-900">種別</dt><dd>{SLOT_KIND[slot.kind]}</dd>
            <dt className="font-bold text-brand-900">コート</dt><dd>{slot.court.name}</dd>
            {slot.instructor && (<><dt className="font-bold text-brand-900">担当</dt><dd>{slot.instructor.name}</dd></>)}
            <dt className="font-bold text-brand-900">料金</dt><dd>{slot.price > 0 ? yen(slot.price) : "無料"}{slot.ticketCost > 0 && `（またはチケット${slot.ticketCost}枚）`}</dd>
            <dt className="font-bold text-brand-900">空き</dt><dd>{left > 0 ? `残り ${left} / 定員 ${slot.capacity}` : "満員"}</dd>
          </dl>
          {(slot.program?.description || slot.note) && <p className="mt-6 whitespace-pre-line border-t pt-6 text-sm leading-7 text-slate-700">{slot.note ?? slot.program?.description}</p>}
          <p className="mt-6 text-xs text-slate-500">キャンセルは開始 {setting?.cancelDeadlineHours ?? 24} 時間前までマイページから可能です。</p>
        </Card>
        <Card className="h-fit">
          {mine ? (
            <>
              <Alert tone="ok">この枠は予約済みです。</Alert>
              <Link href="/my" className="btn-navy mt-4 w-full">マイページで確認</Link>
            </>
          ) : closed ? (
            <Alert>この枠の予約受付は終了しました。</Alert>
          ) : left <= 0 ? (
            <Alert tone="error">満員のため予約できません。</Alert>
          ) : !member ? (
            <>
              <p className="text-sm text-slate-600">予約にはログインが必要です。</p>
              <Link href={`/login?next=/schedule/${slot.id}`} className="btn-ball mt-4 w-full py-3">ログインして予約</Link>
              <Link href="/signup" className="btn-ghost mt-2 w-full">会員登録（無料）</Link>
            </>
          ) : (
            <ActionForm action={memberBook}>
              <input type="hidden" name="slotId" value={slot.id} />
              {payNote && <p className="mb-4 text-sm text-slate-600">{payNote}</p>}
              <Submit className="btn-ball w-full py-3 text-base">この内容で予約する</Submit>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
