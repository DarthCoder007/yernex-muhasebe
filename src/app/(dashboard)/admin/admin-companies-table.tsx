"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { EyeIcon, SearchIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AnimatePresence, motion } from "@/components/motion/motion";
import { COMPANY_TYPE_META, COMPANY_TYPE_VALUES, type CompanyTypeValue } from "@/lib/company-types";
import { cn } from "@/lib/utils";

type CompanyRow = {
  id: string;
  name: string;
  type: CompanyTypeValue;
  taxNumber: string;
  createdAt: string;
  members: number;
  invoices: number;
  expenses: number;
};

export function AdminCompaniesTable({ companies, total }: { companies: CompanyRow[]; total: number }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState<CompanyTypeValue | "ALL">("ALL");
  const visible = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("tr-TR");
    return companies.filter(
      (c) => (type === "ALL" || c.type === type) && (!needle || c.name.toLocaleLowerCase("tr-TR").includes(needle) || c.taxNumber.includes(needle)),
    );
  }, [companies, q, type]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle className="text-base">
          Şirketler <span className="text-sm font-normal text-muted-foreground">({visible.length} / {total})</span>
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ünvan veya VKN/TCKN" aria-label="Şirket ara" className="h-9 w-56 pl-8" />
          </div>
          <div className="flex flex-wrap gap-1">
            {(["ALL", ...COMPANY_TYPE_VALUES] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                aria-pressed={type === t}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs transition-colors",
                  type === t ? "border-primary/40 bg-primary/10 text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t === "ALL" ? "Tümü" : COMPANY_TYPE_META[t].short}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <motion.ul layout className="divide-y" data-testid="admin-companies">
          <AnimatePresence initial={false} mode="popLayout">
            {visible.map((c) => (
              <motion.li key={c.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {COMPANY_TYPE_META[c.type].short} · <span className="font-mono">{c.taxNumber}</span> · {c.members} üye · {c.invoices} fatura · {c.expenses} gider
                  </p>
                </div>
                <Link
                  href={`/admin/sirketler/${c.id}`}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
                >
                  <EyeIcon className="size-3.5" /> Denetle
                </Link>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
        {visible.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Eşleşen şirket yok.</p>}
      </CardContent>
    </Card>
  );
}
