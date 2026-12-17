import { db } from "@/lib/db";
import { canManage } from "@/lib/auth";
import { forbidden, handle, json, notFound, requireAppUser } from "@/lib/swinglab/http";
import { auditApp, familyIds, flags, fullName, guardianNameOf, visibleShareWhere } from "@/lib/swinglab/shares";
import { coachRecipients, pushToStaff } from "@/lib/swinglab/notify";
import { assertCanWrite } from "@/lib/swinglab/consent";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** GET /api/swinglab/shares/:id → 本体（解析結果・骨格・静止画）＋コメント・書き込み */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireAppUser(req);
  const { id } = await params;
  const s = await db.swingShare.findFirst({
    where: await visibleShareWhere(u, id),
    include: {
      member: { select: { id: true, lastName: true, firstName: true, birthDate: true, guardianId: true, guardian: { select: { lastName: true, firstName: true } } } },
      coach: { select: { id: true, name: true } },
      createdByStaff: { select: { id: true, name: true } },
      sharedByMember: { select: { id: true, lastName: true, firstName: true } },
      stills: { orderBy: { order: "asc" } },
      comments: {
        orderBy: { createdAt: "asc" },
        include: { member: { select: { id: true, lastName: true, firstName: true } }, staff: { select: { id: true, name: true } } },
      },
    },
  });
  if (!s) throw notFound();
  const me = u.kind === "member" ? u.member.id : u.staff.id;
  return json({
    id: s.id,
    memberId: s.memberId,
    memberName: fullName(s.member),
    guardianName: guardianNameOf(s.member),
    from: s.createdByStaffId ? "staff" : "member",
    kind: s.kind,
    rally: s.kind === "rally" ? s.rallyStats : null,
    sharedBy: s.sharedByMember ? { id: s.sharedByMember.id, name: fullName(s.sharedByMember) } : null,
    createdBy: s.createdByStaff,
    coach: s.coach,
    toFacility: s.toFacility,
    stroke: s.stroke,
    hand: s.hand,
    view: s.view,
    recordedAt: s.recordedAt,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    note: s.note,
    counts: { alert: s.alertCount, caution: s.cautionCount, reference: s.referenceCount },
    confidence: s.confidence,
    result: s.result,
    track: s.track,
    stills: s.stills.map((x) => ({ id: x.id, t: x.t, jpegBase64: Buffer.from(x.jpeg).toString("base64") })),
    comments: s.comments.map((c) => ({
      id: c.id,
      author: c.staff
        ? { kind: "staff", id: c.staff.id, name: c.staff.name }
        : c.member
          ? { kind: "member", id: c.member.id, name: fullName(c.member), asGuardian: c.member.id !== s.memberId }
          : null,
      mine: (c.staffId ?? c.memberId) === me,
      deleted: Boolean(c.deletedAt),
      body: c.deletedAt ? null : c.body,
      t: c.t,
      drawing: c.deletedAt ? null : c.drawing,
      createdAt: c.createdAt,
    })),
    ...flags(u, s),
  });
});

/**
 * DELETE /api/swinglab/shares/:id：共有を取り消す（サーバーから削除。静止画・コメント・書き込みも消える）
 * できるのは 共有した本人・保護者（持ち主が18歳未満の子のときだけ：CEO決定 S8）と管理者（ADMIN/OWNER、操作ログに残す）。コーチは取り消せない
 */
export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireAppUser(req);
  const { id } = await params;
  const s = await db.swingShare.findUnique({
    where: { id },
    select: { id: true, memberId: true, coachId: true, toFacility: true, createdByStaffId: true, member: { select: { lastName: true, firstName: true } } },
  });
  if (u.kind === "member") {
    assertCanWrite(u); // 18歳未満の子ども本人は取り消せない（保護者が行う）
    if (!s || !(await familyIds(u.member.id)).includes(s.memberId)) throw notFound();
    const recipients = s.createdByStaffId ? [] : await coachRecipients(s);
    await db.swingShare.delete({ where: { id } });
    await auditApp(u, "swinglab.share.delete", id);
    await pushToStaff(recipients, "revoked", fullName(s.member), { shareId: id, type: "revoked" });
    return json({ ok: true });
  }
  if (!canManage(u.staff.role)) throw forbidden("共有の取り消しは会員さん（保護者）が行います");
  if (!s) throw notFound();
  await db.swingShare.delete({ where: { id } });
  await auditApp(u, "swinglab.share.admin_delete", id, `member:${s.memberId}`);
  return json({ ok: true });
});
