"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const LINKS = [
  { href: "/schedule", label: "スケジュール" },
  { href: "/plans", label: "料金プラン" },
  { href: "/#access", label: "アクセス" },
];

export function SiteNav({ loggedIn, memberName }: { loggedIn: boolean; memberName: string | null }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const cta = loggedIn ? (
    <Link href="/my" onClick={() => setOpen(false)} className="rounded-full bg-ball-400 px-4 py-2 text-sm font-bold text-brand-950 hover:bg-ball-300">
      マイページ{memberName ? `（${memberName}様）` : ""}
    </Link>
  ) : (
    <>
      <Link href="/login" onClick={() => setOpen(false)} className="text-sm font-medium text-white/90 hover:text-white">ログイン</Link>
      <Link href="/signup" onClick={() => setOpen(false)} className="rounded-full bg-ball-400 px-4 py-2 text-sm font-bold text-brand-950 hover:bg-ball-300">会員登録</Link>
    </>
  );
  return (
    <>
      <nav className="hidden items-center gap-6 md:flex">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={`text-sm font-medium hover:text-ball-300 ${path === l.href ? "text-ball-300" : "text-white/90"}`}>{l.label}</Link>
        ))}
        {cta}
      </nav>
      <button className="rounded-md border border-white/20 px-3 py-1.5 text-sm md:hidden" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "閉じる" : "メニュー"}
      </button>
      {open && (
        <div className="absolute inset-x-0 top-16 border-b border-white/10 bg-brand-950 px-4 pb-6 pt-2 md:hidden">
          <ul className="mb-4 divide-y divide-white/10">
            {LINKS.map((l) => (
              <li key={l.href}><Link href={l.href} onClick={() => setOpen(false)} className="block py-3 text-white/90">{l.label}</Link></li>
            ))}
          </ul>
          <div className="flex items-center gap-4">{cta}</div>
        </div>
      )}
    </>
  );
}
