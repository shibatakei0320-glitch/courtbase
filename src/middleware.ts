import { NextResponse, type NextRequest } from "next/server";

const ADMIN_PUBLIC = ["/admin/setup", "/admin/login", "/admin/forgot-password", "/admin/reset-password"];

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const redirectTo = (path: string) => {
    const url = req.nextUrl.clone();
    url.pathname = path;
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  };
  if (pathname.startsWith("/admin")) {
    const isPublic = ADMIN_PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"));
    if (!isPublic && !req.cookies.has("cb_session")) return redirectTo("/admin/login");
  } else if (pathname === "/my" || pathname.startsWith("/my/")) {
    if (!req.cookies.has("pl_member")) return redirectTo("/login");
  }
  const reqHeaders = new Headers(req.headers);
  reqHeaders.set("x-pathname", pathname);
  return NextResponse.next({ request: { headers: reqHeaders } });
}

export const config = { matcher: ["/((?!_next/|api/|favicon.ico|icon.svg).*)"] };
