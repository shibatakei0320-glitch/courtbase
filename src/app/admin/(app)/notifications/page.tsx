import { Badge, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";

export const metadata = { title: "通知履歴" };

export default async function NotificationsPage() {
  await requireStaff(["OWNER", "ADMIN"]);
  const logs = await db.notificationLog.findMany({ include: { member: { select: { lastName: true, firstName: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
  return (
    <>
      <PageHeader title="通知履歴（メール・LINE）" />
      <div className="card overflow-x-auto">
        {logs.length === 0 ? <Empty>通知はまだありません</Empty> : (
          <table className="table">
            <thead><tr><th>日時</th><th>会員</th><th>経路</th><th>件名</th><th>結果</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td>{fmtDateTime(l.createdAt)}</td>
                  <td>{l.member ? `${l.member.lastName} ${l.member.firstName}` : "-"}</td>
                  <td>{l.channel === "EMAIL" ? "メール" : "LINE"}</td>
                  <td>{l.subject}</td>
                  <td title={l.error ?? ""}><Badge tone={l.status === "SENT" ? "green" : l.status === "FAILED" ? "red" : "gray"}>{l.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
