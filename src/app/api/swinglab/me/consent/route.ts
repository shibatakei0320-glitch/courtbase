import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ApiError, forbidden, handle, json, notFound, readJson, requireAppUser } from "@/lib/swinglab/http";
import { assertCanWrite, consentOf, effective, isMinor, putConsentSchema } from "@/lib/swinglab/consent";
import { auditApp, swingFamilyMember } from "@/lib/swinglab/shares";

export const dynamic = "force-dynamic";

/** GET /api/swinglab/me/consent?memberId=（省略時は自分。保護者は18歳未満の子どもの分も。18歳以上の子は 404：CEO決定 S8） → { consent } */
export const GET = handle(async (req: NextRequest) => {
  const u = await requireAppUser(req);
  if (u.kind !== "member") throw forbidden("同意の設定は会員（保護者）のものです");
  const m = await swingFamilyMember(u.member, req.nextUrl.searchParams.get("memberId"));
  if (!m) throw notFound();
  return json({ consent: await consentOf(m) });
});

/**
 * PUT /api/swinglab/me/consent { memberId?, termsVersion?, receiveFromCoach?, shareStills?, guardianConsent? } → { consent, revokedShares }
 * - 未成年の設定は保護者だけが変えられる（本人のトークンでは 403）
 * - guardianConsent は保護者が子どもの分に付ける。false にすると、その子の共有はすべて取り消す（サーバーから削除）
 */
export const PUT = handle(async (req: Request) => {
  const u = await requireAppUser(req);
  if (u.kind !== "member") throw forbidden("同意の設定は会員（保護者）のものです");
  assertCanWrite(u);
  const input = await readJson(req, putConsentSchema);
  const m = await swingFamilyMember(u.member, input.memberId);
  if (!m) throw notFound();
  const minor = isMinor(m);
  const byGuardian = m.id !== u.member.id;
  if (minor && !byGuardian) throw forbidden("18歳未満の方の設定は、保護者の方が行ってください");
  if (input.guardianConsent !== undefined && !(minor && byGuardian)) {
    throw new ApiError(400, "invalid_input", "保護者の同意は、保護者が18歳未満のお子さまの分に付けるものです");
  }

  const now = new Date();
  const current = await db.swingConsent.findUnique({ where: { memberId: m.id } });
  const base = effective(m, current);
  const data = {
    ...(input.termsVersion !== undefined ? { termsVersion: input.termsVersion, termsAgreedAt: now } : {}),
    ...(input.receiveFromCoach !== undefined ? { receiveFromCoach: input.receiveFromCoach } : {}),
    ...(input.shareStills !== undefined ? { shareStills: input.shareStills } : {}),
    ...(input.guardianConsent === true ? { guardianId: u.member.id, guardianConsentAt: now } : {}),
    ...(input.guardianConsent === false ? { guardianId: null, guardianConsentAt: null, receiveFromCoach: false } : {}),
    updatedByMemberId: u.member.id,
  };
  const saved = await db.swingConsent.upsert({
    where: { memberId: m.id },
    create: { memberId: m.id, shareStills: base.shareStills, ...data },
    update: data,
  });

  let revokedShares = 0;
  if (input.guardianConsent === false) {
    revokedShares = (await db.swingShare.deleteMany({ where: { memberId: m.id } })).count;
  }
  const changed = Object.entries(input)
    .filter(([k]) => k !== "memberId")
    .map(([k, v]) => `${k}=${v}`)
    .join(" ");
  await auditApp(u, "swinglab.consent.update", m.id, [changed, revokedShares ? `revoked:${revokedShares}` : ""].filter(Boolean).join(" "));
  return json({ consent: effective(m, saved), revokedShares });
});
