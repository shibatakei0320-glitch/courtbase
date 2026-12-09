import { openPage } from "@/lib/swinglab/copy";

export const metadata = { title: openPage.title, robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * LINE 通知のリンク先。アプリを入れていない人向けの案内だけで、共有の中身は表示しない
 * ストアの URL は SWINGLAB_APP_STORE_URL / SWINGLAB_GOOGLE_PLAY_URL（未設定なら出さない）
 */
export default async function SwingLabOpen({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const s = (await searchParams).s;
  const id = s && /^[A-Za-z0-9_-]{1,64}$/.test(s) ? s : null;
  const deepLink = id ? `swinglab://shares/${id}` : "swinglab://";
  const appStore = process.env.SWINGLAB_APP_STORE_URL;
  const googlePlay = process.env.SWINGLAB_GOOGLE_PLAY_URL;
  return (
    <main className="mx-auto max-w-md px-6 py-16 text-center">
      <h1 className="mb-4 text-xl font-bold">{openPage.title}</h1>
      <p className="mb-8 text-slate-600">{openPage.body}</p>
      <div className="flex flex-col gap-3">
        <a className="btn-primary" href={deepLink}>{openPage.openApp}</a>
        {appStore && <a className="btn-secondary" href={appStore}>{openPage.appStore}</a>}
        {googlePlay && <a className="btn-secondary" href={googlePlay}>{openPage.googlePlay}</a>}
      </div>
    </main>
  );
}
