import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { handle, json, notFound, requireAppUser } from "@/lib/swinglab/http";
import { auditApp, visibleShareWhere } from "@/lib/swinglab/shares";
import { assertCanWrite } from "@/lib/swinglab/consent";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; commentId: string }> };

/** DELETE /api/swinglab/shares/:id/comments/:commentId：自分のコメント・書き込みを消す（「削除されました」として残る） */
export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireAppUser(req);
  assertCanWrite(u);
  const { id, commentId } = await params;
  const share = await db.swingShare.findFirst({ where: await visibleShareWhere(u, id), select: { id: true } });
  if (!share) throw notFound();
  const { count } = await db.swingComment.updateMany({
    where: { id: commentId, shareId: id, deletedAt: null, ...(u.kind === "member" ? { memberId: u.member.id } : { staffId: u.staff.id }) },
    data: { deletedAt: new Date(), body: "", drawing: Prisma.DbNull },
  });
  if (!count) throw notFound();
  await auditApp(u, "swinglab.comment.delete", id);
  return json({ ok: true });
});
