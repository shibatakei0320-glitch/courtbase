import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { forbidden, handle, json, notFound, readJson, requireAppUser } from "@/lib/swinglab/http";
import { createCommentSchema } from "@/lib/swinglab/schema";
import { auditApp, fullName, visibleShareWhere } from "@/lib/swinglab/shares";
import { coachRecipients, notifyMemberLine, pushToStaff } from "@/lib/swinglab/notify";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/swinglab/shares/:id/comments { body, t?, drawing? }
 * 書き込み（drawing）はコーチのみ（MVP）。コーチ → 会員（保護者）へ LINE、会員 → コーチへプッシュ
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireAppUser(req);
  const { id } = await params;
  const input = await readJson(req, createCommentSchema, 256 * 1024);
  const share = await db.swingShare.findFirst({
    where: await visibleShareWhere(u, id),
    select: { id: true, memberId: true, coachId: true, toFacility: true, member: { select: { lastName: true, firstName: true } } },
  });
  if (!share) throw notFound();
  if (u.kind === "member" && input.drawing) throw forbidden("書き込みはコーチのみです");

  const now = new Date();
  const [comment] = await db.$transaction([
    db.swingComment.create({
      data: {
        shareId: id,
        body: input.body,
        t: input.t ?? null,
        drawing: (input.drawing ?? undefined) as Prisma.InputJsonValue | undefined,
        ...(u.kind === "member" ? { memberId: u.member.id } : { staffId: u.staff.id }),
      },
      select: { id: true, createdAt: true },
    }),
    db.swingShare.update({
      where: { id },
      data: u.kind === "member" ? { lastMemberAt: now, memberReadAt: now } : { lastCoachAt: now, coachReadAt: now },
    }),
  ]);
  await auditApp(u, "swinglab.comment.create", id, input.drawing ? "drawing" : undefined);

  if (u.kind === "staff") {
    await notifyMemberLine(id, "replied");
  } else {
    // 共有先のコーチ＋このスレッドでコメントしたコーチ
    const commented = await db.swingComment.findMany({ where: { shareId: id, staffId: { not: null }, staff: { active: true } }, select: { staffId: true }, distinct: ["staffId"] });
    const to = new Set([...(await coachRecipients(share)), ...commented.map((c) => c.staffId as string)]);
    await pushToStaff([...to], "commented", fullName(share.member), { shareId: id, type: "commented" });
  }
  return json({ id: comment.id, createdAt: comment.createdAt }, 201);
});
