import { db } from "@/lib/db";
import { handle, json, notFound, requireAppUser } from "@/lib/swinglab/http";
import { visibleShareWhere } from "@/lib/swinglab/shares";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** POST /api/swinglab/shares/:id/read：既読にする（最終更新日時＝保存期間の起点は動かさない） */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireAppUser(req);
  const { id } = await params;
  const share = await db.swingShare.findFirst({ where: await visibleShareWhere(u, id), select: { id: true } });
  if (!share) throw notFound();
  if (u.kind === "member") await db.$executeRaw`UPDATE "SwingShare" SET "memberReadAt" = now() WHERE "id" = ${id}`;
  else await db.$executeRaw`UPDATE "SwingShare" SET "coachReadAt" = now() WHERE "id" = ${id}`;
  return json({ ok: true });
});
