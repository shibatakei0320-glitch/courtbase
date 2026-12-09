import "server-only";
import type { Member, SwingConsent } from "@prisma/client";
import { z } from "zod";
import { db } from "../db";
import { ApiError } from "./http";
import type { AppUser } from "./auth";

/*
 * SwingLab の同意（CEO決定：brief.md）
 * - 会員ごとに：規約の版、「コーチからの送付を受け取る」、「静止画を共有に含める」
 * - 18歳未満は保護者の同意が必要（同意した保護者の会員IDと日時を残す）。未成年の設定を変えられるのは保護者だけ
 * - 記録がないときの既定：受け取りオフ、静止画は成人オン・未成年オフ、保護者の同意なし
 */
export const ADULT_AGE = 18;

type MemberLike = Pick<Member, "id" | "birthDate" | "guardianId">;

/** 18歳未満か（JST の日付で計算）。生年月日がなく保護者がひも付いていれば未成年とみなす */
export function isMinor(m: Pick<Member, "birthDate" | "guardianId">, now = new Date()): boolean {
  if (!m.birthDate) return Boolean(m.guardianId);
  const jst = (d: Date) => new Date(d.getTime() + 9 * 3600_000);
  const b = jst(m.birthDate), n = jst(now);
  let age = n.getUTCFullYear() - b.getUTCFullYear();
  if (n.getUTCMonth() < b.getUTCMonth() || (n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate())) age--;
  return age < ADULT_AGE;
}

export type EffectiveConsent = {
  memberId: string;
  minor: boolean;
  termsVersion: string | null;
  termsAgreedAt: Date | null;
  receiveFromCoach: boolean;
  shareStills: boolean;
  guardianConsent: { guardianId: string; at: Date } | null;
  /** 会員側から共有できるか（未成年は保護者の同意が必要） */
  canShare: boolean;
  updatedAt: Date | null;
};

export function effective(m: MemberLike, c: SwingConsent | null): EffectiveConsent {
  const minor = isMinor(m);
  const guardianConsent = minor && c?.guardianId && c.guardianConsentAt ? { guardianId: c.guardianId, at: c.guardianConsentAt } : null;
  return {
    memberId: m.id,
    minor,
    termsVersion: c?.termsVersion ?? null,
    termsAgreedAt: c?.termsAgreedAt ?? null,
    receiveFromCoach: c?.receiveFromCoach ?? false,
    shareStills: c?.shareStills ?? !minor,
    guardianConsent,
    canShare: !minor || Boolean(guardianConsent),
    updatedAt: c?.updatedAt ?? null,
  };
}

export async function consentOf(m: MemberLike) {
  return effective(m, await db.swingConsent.findUnique({ where: { memberId: m.id } }));
}

export const consentRequired = (status: 400 | 403, message: string) => new ApiError(status, "consent_required", message);

export const putConsentSchema = z
  .object({
    memberId: z.string().min(1).max(64).optional(),
    termsVersion: z.string().trim().min(1).max(32).optional(),
    receiveFromCoach: z.boolean().optional(),
    shareStills: z.boolean().optional(),
    /** 保護者のみ：子どもの SwingLab 利用への同意。false にすると、その子の共有はすべて取り消される */
    guardianConsent: z.boolean().optional(),
  })
  .strict();

/*
 * 18歳未満の子ども本人のトークン（CEO決定 S2／P2、仕様4.5）：アプリでは閲覧のみ
 * - 見る（一覧・本体・同意の確認）と既読はできる。ログアウトもできる
 * - 共有の作成・取り消し、コメントの作成・削除、同意の変更、データの削除は 403 junior_read_only（保護者のアカウントで行う）
 */
export const isReadOnlyMember = (u: AppUser) => u.kind === "member" && isMinor(u.member);
export function assertCanWrite(u: AppUser) {
  if (isReadOnlyMember(u)) {
    throw new ApiError(403, "junior_read_only", "18歳未満の方のアカウントでは見ることだけができます。共有やコメントは保護者の方のアカウントから行ってください");
  }
}
