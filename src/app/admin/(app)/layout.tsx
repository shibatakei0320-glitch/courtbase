import Link from "next/link";
import { requireStaff, ROLE_LABEL, canManage } from "@/lib/auth";
import { db } from "@/lib/db";
import { Nav, type NavItem } from "@/components/Nav";
import { logout } from "../(auth)/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: { default: "管理画面", template: "%s | PICKLELAND 管理" }, robots: { index: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireStaff();
  const setting = await db.setting.findUnique({ where: { id: 1 } });
  const items: NavItem[] = [
    { href: "/admin/dashboard", label: "ダッシュボード" },
    { href: "/admin/schedule", label: "スケジュール", section: "運営" },
    { href: "/admin/reservations", label: "予約一覧", section: "運営" },
    { href: "/admin/members", label: "会員管理", section: "運営" },
    { href: "/admin/payments", label: "売上・入金", section: "運営" },
  ];
  if (canManage(me.role)) {
    items.push(
      { href: "/admin/master/plans", label: "プラン", section: "マスタ" },
      { href: "/admin/master/programs", label: "プログラム", section: "マスタ" },
      { href: "/admin/master/courts", label: "コート", section: "マスタ" },
      { href: "/admin/staff", label: "スタッフ", section: "システム" },
      { href: "/admin/notifications", label: "通知履歴", section: "システム" },
      { href: "/admin/audit-logs", label: "操作ログ", section: "システム" },
    );
  }
  if (me.role === "OWNER") items.push({ href: "/admin/settings", label: "施設設定", section: "システム" });

  return (
    <div className="min-h-screen md:flex">
      <aside className="relative flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 md:sticky md:top-0 md:block md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto md:border-b-0 md:border-r md:px-3 md:py-4">
        <Link href="/admin/dashboard" className="flex items-center gap-2 md:mb-4 md:px-2">
          <img src="/icon.svg" alt="" className="h-8 w-8" />
          <span className="truncate font-display font-extrabold tracking-wide text-brand-900">{setting?.facilityName ?? "PICKLELAND"}<span className="ml-1.5 align-middle text-[10px] font-semibold text-slate-400">ADMIN</span></span>
        </Link>
        <Nav items={items} />
      </aside>
      <div className="flex-1 min-w-0">
        <header className="flex items-center justify-end gap-3 border-b border-slate-200 bg-white px-4 py-2 text-sm md:px-8">
          <span className="text-slate-600">{me.name}<span className="ml-2 text-xs text-slate-400">{ROLE_LABEL[me.role]}</span></span>
          <Link href="/" target="_blank" className="text-slate-600 hover:text-slate-900">会員サイト↗</Link>
          <Link href="/admin/password" className="text-slate-600 hover:text-slate-900">パスワード変更</Link>
          <form action={logout}><button className="btn-secondary btn-sm">ログアウト</button></form>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
