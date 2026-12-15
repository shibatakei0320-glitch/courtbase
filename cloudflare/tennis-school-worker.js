/**
 * Cloudflare Worker：tennis-school.48k.workers.dev → 48k-tennis.vercel.app へそのまま中継する。
 * Cloudflare の Workers で「tennis-school」という名前のWorkerを作り、この中身を貼り付けて Deploy。
 */
const ORIGIN = "48k-tennis.vercel.app";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const publicHost = url.host;
    url.host = ORIGIN;
    url.protocol = "https:";
    url.port = "";

    const headers = new Headers(request.headers);
    headers.set("x-forwarded-host", publicHost);
    const res = await fetch(url, {
      method: request.method,
      headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
      redirect: "manual",
    });

    const out = new Response(res.body, res);
    const loc = out.headers.get("location");
    if (loc) out.headers.set("location", loc.replace(`https://${ORIGIN}`, `https://${publicHost}`));
    return out;
  },
};
