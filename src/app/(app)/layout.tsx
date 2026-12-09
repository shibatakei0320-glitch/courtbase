import { BRAND, BRAND_MARK, SCHOOL } from "@/lib/brand";
import Link from "next/link";
import { requireStaff, ROLE_LABEL, canManage } from "@/lib/auth";
import { db } from "@/lib/db";
import { Nav, type NavItem } from "@/components/Nav";
import { logout } from "../(auth)/actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireStaff();
  const [setting, open, trials, waits] = await Promise.all([
    db.setting.findUnique({ where: { id: 1 } }),
    db.lineContact.count({ where: { needsReply: true } }),
    SCHOOL ? db.trial.count({ where: { status: "REQUESTED" } }) : 0,
    SCHOOL ? db.classWaitlist.count() : 0,
  ]);
  const items: NavItem[] = [
    { href: "/dashboard", label: "ダッシュボード" },
    ...(SCHOOL ? [{ href: "/inbox", label: open > 0 ? `LINE受信箱（${open}）` : "LINE受信箱" }] : []),
    ...(setting?.facilityMode ? [{ href: "/checkin", label: "入退場（QR）" }] : []),
    { href: "/schedule", label: "スケジュール" },
    { href: "/reservations", label: "予約一覧" },
    { href: "/members", label: "会員" },
    ...(SCHOOL
      ? [
          { href: "/attendance", label: "出欠・雨天中止", section: "スクール" },
          { href: "/classes", label: "クラス", section: "スクール" },
          { href: "/enrollments", label: "在籍台帳", section: "スクール" },
          { href: "/makeups", label: "振替", section: "スクール" },
          { href: "/trials", label: trials > 0 ? `体験レッスン（新${trials}）` : "体験レッスン", section: "スクール" },
          { href: "/waitlist", label: waits > 0 ? `キャンセル待ち（${waits}）` : "キャンセル待ち", section: "スクール" },
          { href: "/renewals", label: "保険・協会の更新", section: "スクール" },
          { href: "/strings", label: "ガット張替", section: "スクール" },
          { href: "/swinglab-shares", label: "SwingLab共有", section: "スクール" },
          { href: "/events", label: "48Kのイベント", section: "大会・イベント" },
          { href: "/tournaments", label: "協会・外部の大会", section: "大会・イベント" },
          { href: "/tuition", label: "月謝", section: "お金" },
          { href: "/tuition/unpaid", label: "未納の一覧", section: "お金" },
          { href: "/payments", label: "売上", section: "お金" },
          ...(canManage(me.role) ? [{ href: "/reports", label: "経営の数字", section: "お金" }] : []),
        ]
      : [{ href: "/payments", label: "売上" }]),
  ];
  if (canManage(me.role)) {
    if (me.role === "OWNER") items.push({ href: "/settings", label: "施設設定", section: "設定" });
    items.push(
      { href: "/master/courts", label: "コート", section: "設定" },
      { href: "/master/programs", label: "プログラム", section: "設定" },
      ...(SCHOOL ? [{ href: "/master/levels", label: "レベル", section: "設定" }] : []),
      { href: "/master/plans", label: "会員プラン", section: "設定" },
      { href: "/staff", label: "スタッフ", section: "設定" },
      { href: "/audit-logs", label: "操作ログ", section: "設定" },
    );
  }

  return (
    <div className="min-h-screen md:flex">
      <aside className="relative flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 md:sticky md:top-0 md:block md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto md:border-b-0 md:border-r md:px-3 md:py-4">
        <Link href="/dashboard" className="flex items-center gap-2 md:mb-4 md:px-2">
          <span className="flex h-8 min-w-8 px-1 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">{BRAND_MARK}</span>
          <span className="truncate font-bold">{setting?.facilityName ?? BRAND}</span>
        </Link>
        <Nav items={items} />
      </aside>
      <div className="flex-1 min-w-0">
        <header className="flex items-center justify-end gap-3 border-b border-slate-200 bg-white px-4 py-2 text-sm md:px-8">
          <span className="text-slate-600">{me.name}<span className="ml-2 text-xs text-slate-400">{ROLE_LABEL[me.role]}</span></span>
          <Link href="/password" className="text-slate-600 hover:text-slate-900">パスワード変更</Link>
          <form action={logout}><button className="btn-secondary btn-sm">ログアウト</button></form>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
