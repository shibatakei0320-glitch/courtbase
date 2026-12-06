import { NextResponse, type NextRequest } from "next/server";
import { lineConfigured } from "@/lib/line";
import { appUrl } from "@/lib/url";
import { APP_REDIRECT_COOKIE, appRedirectUrl, safeAppRedirect, signAppRedirect } from "@/lib/swinglab/auth";

export const dynamic = "force-dynamic";

/**
 * 会員の LINE ログイン（アプリから端末のブラウザで開く）
 * GET /api/swinglab/auth/line/start?redirect=swinglab://auth
 * → 既存の LINE ログイン（/api/line/login → /api/line/callback）→ swinglab://auth?code=<一回限り・5分>
 */
export async function GET(req: NextRequest) {
  const redirect = safeAppRedirect(req.nextUrl.searchParams.get("redirect"));
  if (!redirect) return NextResponse.json({ error: "invalid_redirect", message: "戻り先は swinglab:// のみ使えます" }, { status: 400 });
  if (!(await lineConfigured())) return NextResponse.redirect(appRedirectUrl(redirect, { error: "config" }));
  const res = NextResponse.redirect(`${appUrl()}/api/line/login`);
  res.cookies.set(APP_REDIRECT_COOKIE, signAppRedirect(redirect), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  return res;
}
