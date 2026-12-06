"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2Icon, CheckIcon, ChevronsUpDownIcon, Loader2Icon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { switchCompanyAction } from "@/app/(dashboard)/actions";
import type { CompanySummary } from "@/services/company.service";

const TYPE_SHORT = { SAHIS: "Şahıs", LIMITED: "Ltd.", ANONIM: "A.Ş.", ORTAKLIK: "Ortaklık" } as const;
const ROLE_LABEL = { OWNER: "Sahip", ADMIN: "Yönetici", ACCOUNTANT: "Mali Müşavir", VIEWER: "İzleyici" } as const;

export function CompanySwitcher({ companies, activeId, canCreate = true }: { companies: CompanySummary[]; activeId: string; canCreate?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const active = companies.find((c) => c.id === activeId) ?? companies[0];

  const select = (id: string) => {
    if (id === activeId) return;
    startTransition(async () => {
      try {
        await switchCompanyAction(id);
        router.refresh();
        toast.success(`Aktif şirket: ${companies.find((c) => c.id === id)?.name}`);
      } catch {
        toast.error("Şirket değiştirilemedi.");
      }
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" className="h-10 max-w-80 justify-between gap-3 px-3" />}
      >
        <span className="grid size-6 place-items-center rounded-md bg-primary/10 text-primary">
          {pending ? <Loader2Icon className="size-3.5 animate-spin" /> : <Building2Icon className="size-3.5" />}
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-medium leading-tight">{active.name}</span>
          <span className="block text-[11px] leading-tight text-muted-foreground">
            {TYPE_SHORT[active.type]} · {active.taxNumber}
          </span>
        </span>
        <ChevronsUpDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuGroup>
          <div className="px-2 py-1.5 text-xs text-muted-foreground">Şirketlerim</div>
          {companies.map((c) => (
            <DropdownMenuItem key={c.id} onClick={() => select(c.id)} className="gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {TYPE_SHORT[c.type]} · {ROLE_LABEL[c.role]}
                </span>
              </span>
              {c.id === active.id && <CheckIcon className="text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {canCreate && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.push("/sirket-olustur")} className="gap-3 py-2">
              <PlusIcon /> Yeni şirket ekle
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
