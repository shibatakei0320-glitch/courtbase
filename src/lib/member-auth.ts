import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { newToken, sha256 } from "./tokens";

export const MEMBER_COOKIE = "pl_member";
const DAYS = 30;

export async function createMemberSession(memberId: string) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + DAYS * 86400_000);
  await db.memberSession.create({ data: { id: sha256(token), memberId, expiresAt } });
  (await cookies()).set(MEMBER_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt });
}

export async function destroyMemberSession() {
  const jar = await cookies();
  const t = jar.get(MEMBER_COOKIE)?.value;
  if (t) await db.memberSession.deleteMany({ where: { id: sha256(t) } });
  jar.delete(MEMBER_COOKIE);
}

export const getCurrentMember = cache(async () => {
  const t = (await cookies()).get(MEMBER_COOKIE)?.value;
  if (!t) return null;
  const s = await db.memberSession.findUnique({ where: { id: sha256(t) }, include: { member: { include: { plan: true } } } });
  if (!s || s.expiresAt < new Date() || s.member.status === "WITHDRAWN") return null;
  return { ...s.member, sessionId: s.id };
});

export async function requireMember() {
  const m = await getCurrentMember();
  if (!m) {
    const path = (await headers()).get("x-pathname") ?? "/my";
    redirect(`/login?next=${encodeURIComponent(path)}`);
  }
  return m;
}

/** 使い捨てトークン発行（メール認証・PW再設定・LINE連携） */
export async function issueMemberToken(memberId: string, kind: "VERIFY" | "RESET" | "LINE_LINK", minutes: number, token = newToken()) {
  await db.memberToken.deleteMany({ where: { memberId, kind, usedAt: null } });
  await db.memberToken.create({ data: { memberId, kind, tokenHash: sha256(token), expiresAt: new Date(Date.now() + minutes * 60_000) } });
  return token;
}

export async function consumeMemberToken(token: string, kind: "VERIFY" | "RESET" | "LINE_LINK") {
  const rec = await db.memberToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!rec || rec.kind !== kind || rec.usedAt || rec.expiresAt < new Date()) return null;
  const { count } = await db.memberToken.updateMany({ where: { id: rec.id, usedAt: null }, data: { usedAt: new Date() } });
  return count === 1 ? rec.memberId : null;
}
