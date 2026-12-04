import Link from "next/link";
import { db } from "@/lib/db";
import { getCurrentMember } from "@/lib/member-auth";
import { SiteNav } from "@/components/site/SiteNav";

export const dynamic = "force-dynamic";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [member, setting] = await Promise.all([getCurrentMember(), db.setting.findUnique({ where: { id: 1 } })]);
  const name = setting?.facilityName ?? "PICKLELAND";
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-brand-950/95 text-white backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="" className="h-9 w-9" />
            <span className="leading-tight">
              <span className="block font-display text-lg font-extrabold tracking-[0.08em]">{name}</span>
              {setting?.operatorName && <span className="block text-[10px] tracking-widest text-brand-200">{setting.operatorName}</span>}
            </span>
          </Link>
          <SiteNav loggedIn={!!member} memberName={member ? member.lastName : null} />
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="bg-brand-950 text-brand-100">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-3">
          <div>
            <p className="font-display text-xl font-extrabold tracking-[0.08em] text-white">{name}</p>
            {setting?.tagline && <p className="mt-2 text-sm text-brand-200">{setting.tagline}</p>}
          </div>
          <div className="text-sm leading-7">
            {setting?.address && <p>{setting.address}</p>}
            {setting?.phone && <p>TEL {setting.phone}</p>}
            {setting?.contactEmail && <p>{setting.contactEmail}</p>}
          </div>
          <ul className="text-sm leading-7">
            <li><Link href="/schedule" className="hover:text-ball-300">スケジュール・予約</Link></li>
            <li><Link href="/plans" className="hover:text-ball-300">料金プラン</Link></li>
            <li><Link href="/my" className="hover:text-ball-300">マイページ</Link></li>
          </ul>
        </div>
        <p className="border-t border-white/10 py-4 text-center text-xs text-brand-300">
          © {new Date().getFullYear()} {setting?.operatorName ?? name}
        </p>
      </footer>
    </div>
  );
}
