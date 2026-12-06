import { NextResponse, type NextRequest } from "next/server";
import { lineConfigured } from "@/lib/line";
import { appUrl } from "@/lib/url";
import {
  APP_REDIRECT_COOKIE,
  APP_STATE,
  appLoginCookieOptions,
  PKCE_CHALLENGE,
  redirectToApp,
  safeAppRedirect,
  signAppLogin,
} from "@/lib/swinglab/auth";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * 会員の LINE ログイン（アプリから端末のブラウザで開く）
 * GET /api/swinglab/auth/line/start?redirect=swinglab://auth&code_challenge=<S256>&code_challenge_method=S256&state=<任意>
 * → 既存の LINE ログイン（/api/line/login?app=1 → /api/line/callback）→ swinglab://auth?code=<一回限り・5分>&state=<送った state>
 * PKCE は必須（S256 のみ）。code_challenge は署名付き Cookie で callback まで運び、コードの行に保存する
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const redirect = safeAppRedirect(q.get("redirect"));
  if (!redirect) return NextResponse.json({ error: "invalid_redirect", message: "戻り先は swinglab:// のみ使えます" }, { status: 400, headers: noStore });
  const challenge = q.get("code_challenge") ?? "";
  if (q.get("code_challenge_method") !== "S256" || !PKCE_CHALLENGE.test(challenge)) {
    return NextResponse.json(
      { error: "invalid_pkce", message: "アプリを最新にして、もう一度ログインしてください（code_challenge・S256 が必要です）" },
      { status: 400, headers: noStore },
    );
  }
  const appState = q.get("state");
  if (appState !== null && !APP_STATE.test(appState)) {
    return NextResponse.json({ error: "invalid_state", message: "state の形式が正しくありません" }, { status: 400, headers: noStore });
  }
  if (!(await lineConfigured())) return redirectToApp(redirect, { error: "config", ...(appState ? { state: appState } : {}) });
  const res = NextResponse.redirect(`${appUrl()}/api/line/login?app=1`);
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(APP_REDIRECT_COOKIE, signAppLogin({ redirect, challenge, appState: appState ?? undefined }), appLoginCookieOptions);
  return res;
}
