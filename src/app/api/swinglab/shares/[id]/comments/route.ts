import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ApiError, forbidden, handle, json, notFound, readJson, requireAppUser } from "@/lib/swinglab/http";
import { createCommentSchema, RALLY_PEN_COLORS } from "@/lib/swinglab/schema";
import { assertSwingCoach, auditApp, fullName, visibleShareWhere } from "@/lib/swinglab/shares";
import { assertCanWrite, consentOf, consentRequired } from "@/lib/swinglab/consent";
import { coachRecipients, notifyMemberLine, pushToStaff } from "@/lib/swinglab/notify";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/swinglab/shares/:id/comments { body, t?, drawing? }
 * 書き込み（drawing）はコーチのみ（MVP）。コーチ → 会員（保護者）へ LINE、会員 → コーチへプッシュ
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireAppUser(req);
  assertCanWrite(u); // 18歳未満の子ども本人はコメントしない（閲覧のみ）
  const { id } = await params;
  const input = await readJson(req, createCommentSchema, 256 * 1024);
  const share = await db.swingShare.findFirst({
    where: await visibleShareWhere(u, id),
    select: {
      id: true,
      memberId: true,
      coachId: true,
      toFacility: true,
      createdByStaffId: true,
      kind: true,
      member: { select: { id: true, lastName: true, firstName: true, birthDate: true, guardianId: true } },
    },
  });
  if (!share) throw notFound();
  if (u.kind === "staff") await assertSwingCoach(u.staff.id); // 担当クラスを持つコーチとオーナーだけ（範囲外は 403 not_coach）
  if (u.kind === "member" && input.drawing) throw forbidden("書き込みはコーチのみです");
  // ラリーの共有ではペンはマゼンタとライムだけ（軌跡の水色とシアンが紛れるため）
  if (share.kind === "rally" && input.drawing && !(RALLY_PEN_COLORS as readonly string[]).includes(input.drawing.color)) {
    throw new ApiError(400, "invalid_input", "ラリーの書き込みはマゼンタかライムのペンで行います");
  }
  if (u.kind === "staff" && share.createdByStaffId) {
    // コーチから送った解析へのコメントは、会員が「コーチからの送付を受け取る」をオンにしているときだけ
    // （会員から共有されたものへの返信は、会員が相談したものなので受け取り設定に関係なく書ける）
    const consent = await consentOf(share.member);
    if (!consent.receiveFromCoach || !consent.canShare) throw consentRequired(403, "会員さんがアプリで受け取りを許可していないため、送れません");
  }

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
