export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-8 flex items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Henüz geliştirilmemiş modüller için yer tutucu. */
export function ComingSoon({ step, children }: { step: number; children: React.ReactNode }) {
  return (
    <div className="grid place-items-center rounded-xl border border-dashed bg-background px-6 py-24 text-center">
      <div className="max-w-md space-y-2">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Adım {step}</p>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}
