import "server-only";
import type { Member, Staff } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "../db";
import { newToken, sha256 } from "../tokens";
import { sign, unsign } from "../member-auth";

/*
 * SwingLab アプリのログイン
 * - トークンは乱数（32バイト）をアプリに返し、DB には SHA-256 だけを保存する（管理画面・会員ページのセッションと同じ考え方）
 * - 有効期限は30日。スタッフはパスワード変更・無効化・強制ログアウトで失効。会員は退会（WITHDRAWN）で使えなくなる
 * - 会員の LINE ログイン後は一回限りのコード（5分）を swinglab:// に渡し、アプリが POST /auth/exchange でトークンに換える
 */
export const APP_TOKEN_DAYS = 30;
export const AUTH_CODE_MIN = 5;
/** LINE ログインの間、アプリへ戻す先を運ぶ署名付き Cookie */
export const APP_REDIRECT_COOKIE = "sl_app_redirect";

export type AppUser =
  | { kind: "member"; tokenId: string; member: Member }
  | { kind: "staff"; tokenId: string; staff: Staff };

export async function issueAppToken(owner: { memberId: string } | { staffId: string }) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + APP_TOKEN_DAYS * 86400_000);
  await db.swingAppToken.create({ data: { id: sha256(token), expiresAt, ...owner } });
  return { token, expiresAt };
}

export async function getAppUser(req: NextRequest | Request): Promise<AppUser | null> {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(h.trim());
  if (!m) return null;
  const tokenId = sha256(m[1]);
  const t = await db.swingAppToken.findUnique({ where: { id: tokenId }, include: { member: true, staff: true } });
  if (!t || t.expiresAt < new Date()) return null;
  if (t.member) {
    if (t.member.status === "WITHDRAWN") return null;
    return { kind: "member", tokenId, member: t.member };
  }
  if (t.staff) {
    if (!t.staff.active) return null;
    // パスワードを変えたら、それより前のアプリのログインは無効
    if (t.createdAt < t.staff.passwordChangedAt) return null;
    return { kind: "staff", tokenId, staff: t.staff };
  }
  return null;
}

/** 一回限りのコードを作る（会員の LINE ログイン後） */
export async function issueAuthCode(memberId: string) {
  const code = newToken();
  await db.swingAuthCode.create({ data: { id: sha256(code), memberId, expiresAt: new Date(Date.now() + AUTH_CODE_MIN * 60_000) } });
  return code;
}

/** コードを使う（一度だけ・5分以内）。会員IDを返す */
export async function consumeAuthCode(code: string): Promise<string | null> {
  const id = sha256(code);
  const now = new Date();
  const { count } = await db.swingAuthCode.updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (!count) return null;
  const rec = await db.swingAuthCode.findUnique({ where: { id } });
  return rec?.memberId ?? null;
}

/** 戻り先は swinglab:// のみ許可 */
export function safeAppRedirect(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 200) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "swinglab:") return null;
    return raw;
  } catch {
    return null;
  }
}

export const signAppRedirect = (redirect: string) => sign({ r: redirect, exp: Date.now() + 10 * 60_000 });
export function readAppRedirect(cookie: string | undefined): string | null {
  const v = unsign<{ r: string }>(cookie);
  return safeAppRedirect(v?.r);
}

/** swinglab://auth?code=... / ?error=... を作る（new URL を通すと swinglab://auth/ になるため文字列でつなぐ） */
export function appRedirectUrl(base: string, params: Record<string, string>) {
  return `${base}${base.includes("?") ? "&" : "?"}${new URLSearchParams(params)}`;
}

/** アプリへ戻すリダイレクト（NextResponse.redirect は URL を正規化するので Location を直接書く） */
export function redirectToApp(base: string, params: Record<string, string>) {
  return new NextResponse(null, { status: 302, headers: { Location: appRedirectUrl(base, params), "Cache-Control": "no-store" } });
}
