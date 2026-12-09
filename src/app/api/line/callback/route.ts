import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { verifyLineCode } from "@/lib/line";
import { createMemberSession, LINE_PENDING_COOKIE, sign } from "@/lib/member-auth";
import { appUrl } from "@/lib/url";
import { APP_REDIRECT_COOKIE, issueAuthCode, readAppLogin, redirectToApp } from "@/lib/swinglab/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const base = appUrl();
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const [savedState, nonce] = (req.cookies.get("pl_line_state")?.value ?? "").split(".");
  // SwingLab アプリからのログイン（/api/swinglab/auth/line/start → /api/line/login?app=1）なら、結果をアプリ（swinglab://）へ返す。
  // アプリ用 Cookie は /api/line/login で LINE の state と結びつけてある（結びついていないものは使わない）
  const appLogin = readAppLogin(req.cookies.get(APP_REDIRECT_COOKIE)?.value);
  const app = appLogin?.lineState ? appLogin : null;
  const toApp = (params: Record<string, string>) => {
    const r = redirectToApp(app!.redirect, { ...params, ...(app!.appState ? { state: app!.appState } : {}) });
    r.cookies.delete(APP_REDIRECT_COOKIE);
    r.cookies.delete("pl_line_state");
    return r;
  };
  if (!code || !state || !savedState || state !== savedState || !nonce || (app && app.lineState !== state)) {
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
    // 18歳未満の本人でもコードは出す（閲覧のみ。共有・コメントなどの書き込みは API 側で 403）
    return toApp({ code: await issueAuthCode(member.id, app.challenge) });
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
  if (appLogin) res.cookies.delete(APP_REDIRECT_COOKIE);
  return res;
}
