import { ActionForm, Submit } from "@/components/ActionForm";
import { Badge, Empty, PageHeader, Pager } from "@/components/ui";
import { canManage, requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { adminDeleteShare } from "./actions";

export const metadata = { title: "SwingLab共有" };
const PER = 50;
const STROKE: Record<string, string> = { serve: "サーブ", forehand: "フォアハンド", backhand_one: "片手バックハンド", backhand_two: "両手バックハンド" };

/*
 * SwingLab の共有の一覧（件数・日時だけ。骨格・数値・静止画・コメントの中身は表示しない）
 * - 管理者：すべての共有（削除できる。操作ログに残る）
 * - スタッフ：自分宛て・施設宛て・自分が送ったもの
 */
export default async function SwingSharesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const me = await requireStaff();
  const admin = canManage(me.role);
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const where = admin ? {} : { OR: [{ coachId: me.id }, { createdByStaffId: me.id }, { toFacility: true }] };
  const [list, total] = await Promise.all([
    db.swingShare.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * PER,
      take: PER,
      select: {
        id: true, kind: true, stroke: true, createdAt: true, updatedAt: true, toFacility: true, createdByStaffId: true,
        member: { select: { lastName: true, firstName: true, guardianId: true } },
        coach: { select: { name: true } },
        _count: { select: { comments: true, stills: true } },
      },
    }),
    db.swingShare.count({ where }),
  ]);
  return (
    <>
      <PageHeader title="SwingLab共有" />
      <p className="mb-4 text-sm text-slate-500">
        アプリで共有された解析の件数・日時です。中身（骨格・数値・静止画・コメント）はアプリで、共有先のコーチだけが見られます。最終更新から2年で自動的に削除されます。
      </p>
      <div className="card overflow-x-auto">
        {list.length === 0 ? <Empty>まだ共有はありません</Empty> : (
          <table className="table">
            <thead><tr><th>共有日時</th><th>会員</th><th>向き</th><th>宛先コーチ</th><th>ストローク</th><th>コメント</th><th>静止画</th><th>最終更新</th>{admin && <th></th>}</tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id}>
                  <td>{fmtDateTime(s.createdAt)}</td>
                  <td>{s.member.lastName} {s.member.firstName}{s.member.guardianId && <Badge tone="blue">ジュニア</Badge>}</td>
                  <td>{s.createdByStaffId ? "コーチ→会員" : "会員→コーチ"}</td>
                  <td>{s.coach?.name ?? (s.toFacility ? "施設（コーチ指定なし）" : "-")}</td>
                  <td>{s.kind === "rally" ? "ラリー分析" : s.stroke ? (STROKE[s.stroke] ?? s.stroke) : "-"}</td>
                  <td>{s._count.comments}</td>
                  <td>{s._count.stills}</td>
                  <td>{fmtDateTime(s.updatedAt)}</td>
                  {admin && (
                    <td>
                      <ActionForm action={adminDeleteShare} confirm="この共有をサーバーから削除しますか？（取り消せません。本人からの依頼・退会時の運用として操作ログに残ります）">
                        <input type="hidden" name="id" value={s.id} />
                        <Submit className="btn-secondary btn-sm">削除</Submit>
                      </ActionForm>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pager page={page} total={total} perPage={PER} base="/swinglab-shares" />
    </>
  );
}
