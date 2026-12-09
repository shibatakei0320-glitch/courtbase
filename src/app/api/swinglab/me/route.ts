import { db } from "@/lib/db";
import { fromJst, jstDateKey } from "@/lib/format";
import { handle, json, requireAppUser } from "@/lib/swinglab/http";
import { fullName, isSwingCoach, swingCoachWhere, swingFamilyOf } from "@/lib/swinglab/shares";
import { isMinor } from "@/lib/swinglab/consent";

export const dynamic = "force-dynamic";

/**
 * GET /api/swinglab/me（coaches は在籍中のオーナーと有効なクラスの担当コーチだけ：CEO決定 S6）
 * 会員: { user: { kind, id, name, minor, readOnly }, children: [{id,name}]（18歳未満の子だけ）, coaches: [{id,name,inCharge}] }（在籍クラスの担当コーチが先頭）
 * スタッフ: { user: { kind:"staff", id, name, role } }
 */
export const GET = handle(async (req: Request) => {
  const u = await requireAppUser(req);
  // canCoach：会員への送付・コメントができるか（オーナーか有効なクラスの担当。false なら 403 not_coach になる）
  if (u.kind === "staff") {
    return json({ user: { kind: "staff", id: u.staff.id, name: u.staff.name, role: u.staff.role, canCoach: await isSwingCoach(u.staff.id) } });
  }

  const [self, ...children] = await swingFamilyOf(u.member); // children は18歳未満だけ（CEO決定 S8）
  const today = fromJst(jstDateKey(new Date()));
  const [staff, classes] = await Promise.all([
    db.staff.findMany({ where: swingCoachWhere, select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    db.schoolClass.findMany({
      where: {
        active: true,
        enrollments: {
          some: { memberId: { in: [self.id, ...children.map((c) => c.id)] }, startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gte: today } }] },
        },
      },
      select: { coachId: true },
    }),
  ]);
  const inCharge = new Set(classes.map((c) => c.coachId).filter(Boolean));
  const coaches = staff
    .map((s) => ({ id: s.id, name: s.name, inCharge: inCharge.has(s.id) }))
    .sort((a, b) => Number(b.inCharge) - Number(a.inCharge));
  return json({
    // minor：18歳未満の本人。readOnly：閲覧のみ（共有・コメント・取り消し・同意の変更・データ削除は 403 junior_read_only）
    user: { kind: "member", id: self.id, name: fullName(self), minor: isMinor(self), readOnly: isMinor(self) },
    children: children.map((c) => ({ id: c.id, name: fullName(c) })),
    coaches,
  });
});
