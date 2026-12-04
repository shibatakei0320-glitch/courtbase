export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img src="/icon.svg" alt="" className="mx-auto mb-3 h-12 w-12" />
          <p className="font-display text-xl font-extrabold tracking-wide text-brand-900">PICKLELAND</p>
          <p className="text-xs font-semibold tracking-widest text-slate-400">ADMIN CONSOLE</p>
        </div>
        <div className="card p-6">{children}</div>
      </div>
    </div>
  );
}
