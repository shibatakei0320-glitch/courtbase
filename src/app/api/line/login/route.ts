import { NextResponse, type NextRequest } from "next/server";
import { newToken } from "@/lib/tokens";
import { lineAuthorizeUrl, lineConfigured } from "@/lib/line";
import { appUrl } from "@/lib/url";
import { APP_REDIRECT_COOKIE, appLoginCookieOptions, readAppLogin, signAppLogin } from "@/lib/swinglab/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await lineConfigured())) return NextResponse.redirect(`${appUrl()}/my/login?error=config`);
  const state = newToken();
  const nonce = newToken();
  const res = NextResponse.redirect(await lineAuthorizeUrl(state, nonce));
  res.cookies.set("pl_line_state", `${state}.${nonce}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  // SwingLab アプリからのログイン（/api/swinglab/auth/line/start → ?app=1）なら、アプリ用 Cookie をこの state に結びつける。
  // Web からのログインなら、残っているアプリ用 Cookie を消す（Web のログインがアプリへ戻されないように）
  const app = req.nextUrl.searchParams.get("app") === "1" ? readAppLogin(req.cookies.get(APP_REDIRECT_COOKIE)?.value) : null;
  if (app) res.cookies.set(APP_REDIRECT_COOKIE, signAppLogin({ ...app, lineState: state }), appLoginCookieOptions);
  else if (req.cookies.has(APP_REDIRECT_COOKIE)) res.cookies.delete(APP_REDIRECT_COOKIE);
  return res;
}
