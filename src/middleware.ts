import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/setup", "/login", "/forgot-password", "/reset-password", "/my", "/api/line", "/api/stripe", "/api/cron", "/line"];

// 古いアドレス（48k-tennis.vercel.app）で開いた人は、新しいアドレスへ自動で移す
const OLD_HOST = "48k-tennis.vercel.app";
const NEW_ORIGIN = "https://tennis-school.48k.workers.dev";

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const host = (req.headers.get("host") ?? "").toLowerCase();
  const viaCloudflare = req.headers.has("cf-ray") || req.headers.has("cf-worker") || (req.headers.get("x-forwarded-host") ?? "").includes("workers.dev");
  if (host === OLD_HOST && !viaCloudflare && (req.method === "GET" || req.method === "HEAD") && !pathname.startsWith("/api/")) {
    return NextResponse.redirect(`${NEW_ORIGIN}${pathname}${search}`, 308);
  }
  const isPublic = pathname === "/" || PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"));
  if (!isPublic && !req.cookies.has("cb_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  const reqHeaders = new Headers(req.headers);
  reqHeaders.set("x-pathname", pathname);
  return NextResponse.next({ request: { headers: reqHeaders } });
}

export const config = { matcher: ["/((?!_next/|favicon.ico|api/health).*)"] };
