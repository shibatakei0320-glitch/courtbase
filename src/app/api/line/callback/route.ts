import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { verifyLineCode } from "@/lib/line";
import { createMemberSession, LINE_PENDING_COOKIE, sign } from "@/lib/member-auth";
import { appUrl } from "@/lib/url";
import { APP_REDIRECT_COOKIE, appRedirectUrl, issueAuthCode, readAppRedirect } from "@/lib/swinglab/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const base = appUrl();
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const [savedState, nonce] = (req.cookies.get("pl_line_state")?.value ?? "").split(".");
  // SwingLab アプリからのログイン（/api/swinglab/auth/line/start）なら、結果をアプリ（swinglab://）へ返す
  const app = readAppRedirect(req.cookies.get(APP_REDIRECT_COOKIE)?.value);
  const toApp = (params: Record<string, string>) => {
    const r = NextResponse.redirect(appRedirectUrl(app!, params));
    r.cookies.delete(APP_REDIRECT_COOKIE);
    r.cookies.delete("pl_line_state");
    return r;
  };
  if (!code || !state || !savedState || state !== savedState || !nonce) {
    if (app) return toApp({ error: "state" });
    return NextResponse.redirect(`${base}/my/login?error=state`);
  }
  let profile: { sub: string; name?: string };
  try {
    profile = await verifyLineCode(code, nonce);
  } catch (e) {
    console.error(e);
    if (app) return toApp({ error: "line" });
    return NextResponse.redirect(`${base}/my/login?error=line`);
  }
  const member = await db.member.findUnique({ where: { lineUserId: profile.sub } });
  if (app) {
    // アプリからは新規登録しない（β）。会員でなければ・退会済みならエラーで戻す
    if (!member) return toApp({ error: "not_member" });
    if (member.status === "WITHDRAWN") return toApp({ error: "withdrawn" });
    return toApp({ code: await issueAuthCode(member.id) });
  }
  let res: NextResponse;
  if (member && member.status !== "WITHDRAWN") {
    res = NextResponse.redirect(`${base}/my`);
    await createMemberSession(member.id, res.cookies);
  } else if (member) {
    res = NextResponse.redirect(`${base}/my/login?error=withdrawn`);
  } else {
    res = NextResponse.redirect(`${base}/my/register`);
    res.cookies.set(LINE_PENDING_COOKIE, sign({ sub: profile.sub, name: profile.name, exp: Date.now() + 30 * 60_000 }), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 1800,
    });
  }
  res.cookies.delete("pl_line_state");
  return res;
}
