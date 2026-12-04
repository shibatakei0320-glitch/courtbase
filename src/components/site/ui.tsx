export function Section({ id, eyebrow, title, children, className = "" }: { id?: string; eyebrow?: string; title: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={`mx-auto max-w-6xl px-4 py-16 ${className}`}>
      {eyebrow && <p className="font-display text-sm font-bold tracking-[0.2em] text-brand-500">{eyebrow}</p>}
      <h2 className="mt-1 text-2xl font-black tracking-tight text-brand-950 sm:text-3xl">{title}</h2>
      <div className="mt-8">{children}</div>
    </section>
  );
}

export function PageTitle({ eyebrow, title, lead }: { eyebrow: string; title: string; lead?: string }) {
  return (
    <div className="relative overflow-hidden bg-brand-900 text-white">
      <CourtLines className="absolute -right-24 -top-10 h-72 w-[36rem] opacity-20" />
      <div className="relative mx-auto max-w-6xl px-4 py-12">
        <p className="font-display text-sm font-bold tracking-[0.25em] text-ball-300">{eyebrow}</p>
        <h1 className="mt-1 text-3xl font-black tracking-tight">{title}</h1>
        {lead && <p className="mt-3 max-w-2xl text-sm text-brand-100">{lead}</p>}
      </div>
    </div>
  );
}

/** ピックルボールコートのライン（20×44ft、キッチン7ft）を模した装飾 */
export function CourtLines({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 440 200" className={className} fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
      <rect x="2" y="2" width="436" height="196" />
      <line x1="220" y1="2" x2="220" y2="198" strokeWidth="5" />
      <line x1="150" y1="2" x2="150" y2="198" />
      <line x1="290" y1="2" x2="290" y2="198" />
      <line x1="2" y1="100" x2="150" y2="100" />
      <line x1="290" y1="100" x2="438" y2="100" />
    </svg>
  );
}

export function Alert({ tone = "info", children }: { tone?: "info" | "error" | "ok"; children: React.ReactNode }) {
  const c = tone === "error" ? "border-red-200 bg-red-50 text-red-700" : tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-brand-100 bg-brand-50 text-brand-800";
  return <div className={`rounded-lg border px-4 py-3 text-sm ${c}`}>{children}</div>;
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-slate-200 bg-white p-6 shadow-sm ${className}`}>{children}</div>;
}

export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-slate-50 px-4 py-14">
      <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="mb-6 text-2xl font-black text-brand-950">{title}</h1>
        {children}
      </div>
    </div>
  );
}
