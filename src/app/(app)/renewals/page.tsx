import Link from "next/link";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { lineTo } from "@/lib/family";
import { gradeLabel } from "@/lib/school";
import { renewalTargets } from "@/lib/renewal";
import { renewalAction } from "./actions";

export const metadata = { title: "更新のお知らせ" };

export default async function RenewalsPage() {
  await requireStaff();
  const t = renewalTargets();
  const now = new Date();
  // スクールに在籍している（これから在籍する）有効な会員
  const members = await db.member.findMany({
    where: {
      status: "ACTIVE",
      enrollments: {
        some: { OR: [{ endDate: null }, { endDate: { gte: now } }] },
      },
    },
    include: { guardian: true },
    orderBy: [{ lastKana: "asc" }, { lastName: "asc" }],
  });
  const insurance = members.filter(
    (m) => m.insuranceYear == null || m.insuranceYear < t.insurance,
  );
  const association = members.filter(
    (m) =>
      m.associationNo &&
      (m.associationYear == null || m.associationYear < t.association),
  );

  return (
    <>
      <PageHeader title="更新のお知らせ" />
      <p className="mb-6 text-sm text-slate-600">
        在籍している会員のうち、スポーツ安全保険（4月〜翌3月）と協会の登録の手続きがまだの人です。保険は3月から来年度分、協会の登録は12月から来年分を表示します。会員の画面で年度を入れるか、ここで「更新済みにする」を押すと一覧から外れます。
      </p>
      <Block
        kind="insurance"
        title={`スポーツ安全保険　${t.insurance}年度（${t.insurance}年4月〜${t.insurance + 1}年3月）`}
        list={insurance}
        note={(m) =>
          m.insuranceYear ? `${m.insuranceYear}年度まで` : "加入年度の記録なし"
        }
        message={`${t.insurance}年度のスポーツ安全保険の手続きをお願いします。加入費は受付でお預かりします（すでにご自身で加入されている方は、スクールにお知らせください）。`}
      />
      <Block
        kind="association"
        title={`協会の登録　${t.association}年`}
        list={association}
        note={(m) =>
          `${m.associationName ?? "協会"}・番号 ${m.associationNo}・${m.associationYear ? `${m.associationYear}年まで` : "登録年の記録なし"}`
        }
        message={`${t.association}年の協会の登録更新の時期です。大会に出られる方は、更新のお手続きをお願いします（更新費は受付でお預かりします）。`}
      />
      <p className="mt-2 text-xs text-slate-500">
        協会の登録は、会員の画面で「登録番号」が入っている人だけを表示しています。
      </p>
    </>
  );
}

type M = Awaited<
  ReturnType<typeof db.member.findMany<{ include: { guardian: true } }>>
>[number];

function Block({
  kind,
  title,
  list,
  note,
  message,
}: {
  kind: "insurance" | "association";
  title: string;
  list: M[];
  note: (m: M) => string;
  message: string;
}) {
  return (
    <section className="card mb-6">
      <h2 className="flex items-center justify-between border-b px-4 py-3 font-semibold">
        {title}
        <Badge tone={list.length ? "yellow" : "green"}>
          {list.length ? `未手続き ${list.length}名` : "全員済み"}
        </Badge>
      </h2>
      <ActionForm
        action={renewalAction}
        className="[&>[role]]:mx-4 [&>[role]]:mt-3"
      >
        <input type="hidden" name="kind" value={kind} />
        {list.length === 0 ? (
          <Empty>手続きが必要な人はいません</Empty>
        ) : (
          <>
            <ul className="divide-y">
              {list.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center gap-3 px-4 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name="memberId"
                    value={m.id}
                    defaultChecked
                    aria-label="選ぶ"
                  />
                  <Link
                    className="font-medium text-brand-700 hover:underline"
                    href={`/members/${m.id}`}
                  >
                    {m.lastName} {m.firstName}
                  </Link>
                  <span className="text-xs text-slate-500">
                    {gradeLabel(m.birthDate) ?? ""}
                  </span>
                  <span className="text-xs text-slate-500">{note(m)}</span>
                  {!lineTo(m) && <Badge>LINEなし</Badge>}
                </li>
              ))}
            </ul>
            <div className="space-y-3 border-t p-4">
              <label className="block">
                <span className="label">お知らせの文面</span>
                <textarea
                  className="input"
                  name="message"
                  rows={2}
                  defaultValue={message}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  name="do"
                  value="notify"
                  className="btn-primary"
                >
                  チェックした人にLINEで知らせる
                </button>
                <button
                  type="submit"
                  name="do"
                  value="done"
                  className="btn-secondary"
                >
                  チェックした人を更新済みにする
                </button>
              </div>
            </div>
          </>
        )}
      </ActionForm>
    </section>
  );
}
