import "server-only";
import { createHash, timingSafeEqual } from "crypto";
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
 * - PKCE（RFC 7636、S256 のみ）：start で code_challenge を受け取り、署名付き Cookie → コードの行に保存。
 *   exchange で codeVerifier を確かめる（他のアプリが swinglab:// を横取りしてコードを得ても交換できない）
 * - CSRF：アプリ用 Cookie は /api/line/login で LINE の state と結びつける。callback は state が一致したときだけアプリへ返す
 */
export const APP_TOKEN_DAYS = 30;
export const AUTH_CODE_MIN = 5;
/** LINE ログインの間、アプリへ戻す先・PKCE の challenge・アプリの state を運ぶ署名付き Cookie */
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
export async function issueAuthCode(memberId: string, codeChallenge: string) {
  const code = newToken();
  await db.swingAuthCode.create({
    data: { id: sha256(code), memberId, codeChallenge, expiresAt: new Date(Date.now() + AUTH_CODE_MIN * 60_000) },
  });
  return code;
}

/** PKCE：code_verifier は 43〜128 文字の [A-Za-z0-9-._~]、code_challenge は BASE64URL(SHA256(verifier))＝43 文字 */
export const PKCE_VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
export const PKCE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
export const pkceChallengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
function pkceMatches(verifier: string, challenge: string | null | undefined) {
  if (!challenge || !PKCE_VERIFIER.test(verifier)) return false;
  const a = Buffer.from(pkceChallengeOf(verifier)), b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * コードを使う（一度だけ・5分以内・PKCE の verifier が合うこと）。会員IDを返す
 * verifier が合わなくてもコードは使用済みにする（横取りしたコードで何度も試させない）
 */
export async function consumeAuthCode(code: string, codeVerifier: string): Promise<{ memberId: string } | { error: "invalid_code" | "pkce" }> {
  const id = sha256(code);
  const now = new Date();
  const { count } = await db.swingAuthCode.updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (!count) return { error: "invalid_code" };
  const rec = await db.swingAuthCode.findUnique({ where: { id } });
  if (!rec) return { error: "invalid_code" };
  if (!pkceMatches(codeVerifier, rec.codeChallenge)) return { error: "pkce" };
  return { memberId: rec.memberId };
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

/** アプリが付けてくる state（任意）。戻すときにそのまま返す */
export const APP_STATE = /^[A-Za-z0-9_-]{16,128}$/;

export type AppLogin = {
  /** 戻り先（swinglab://…） */
  redirect: string;
  /** PKCE の code_challenge（S256） */
  challenge: string;
  /** アプリの state（あれば戻り先に付けて返す） */
  appState?: string;
  /** /api/line/login が付ける LINE の state（callback の state と一致したときだけアプリへ返す） */
  lineState?: string;
};

const APP_LOGIN_MS = 10 * 60_000;
export const signAppLogin = (v: AppLogin) =>
  sign({ r: v.redirect, c: v.challenge, s: v.appState, ls: v.lineState, exp: Date.now() + APP_LOGIN_MS });
export function readAppLogin(cookie: string | undefined): AppLogin | null {
  const v = unsign<{ r?: string; c?: string; s?: string; ls?: string }>(cookie);
  const redirect = safeAppRedirect(v?.r);
  if (!v || !redirect || !v.c || !PKCE_CHALLENGE.test(v.c)) return null;
  return {
    redirect,
    challenge: v.c,
    appState: v.s && APP_STATE.test(v.s) ? v.s : undefined,
    lineState: typeof v.ls === "string" ? v.ls : undefined,
  };
}
export const appLoginCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: APP_LOGIN_MS / 1000,
};

/** swinglab://auth?code=... / ?error=... を作る（new URL を通すと swinglab://auth/ になるため文字列でつなぐ） */
export function appRedirectUrl(base: string, params: Record<string, string>) {
  return `${base}${base.includes("?") ? "&" : "?"}${new URLSearchParams(params)}`;
}

/** アプリへ戻すリダイレクト（NextResponse.redirect は URL を正規化するので Location を直接書く） */
export function redirectToApp(base: string, params: Record<string, string>) {
  return new NextResponse(null, { status: 302, headers: { Location: appRedirectUrl(base, params), "Cache-Control": "no-store" } });
}
