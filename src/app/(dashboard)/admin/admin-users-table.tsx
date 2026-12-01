"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CopyIcon, KeyRoundIcon, SearchIcon, ShieldCheckIcon, ShieldOffIcon, UserCheckIcon, UserXIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AnimatePresence, LayoutGroup, motion } from "@/components/motion/motion";
import { COMPANY_TYPE_META } from "@/lib/company-types";
import { cn } from "@/lib/utils";
import type { AdminUserRow } from "@/services/admin.service";
import { resetPasswordAction, setUserFlagsAction } from "./actions";

type Status = "all" | "active" | "suspended" | "admin";
const FILTERS: { value: Status; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "active", label: "Aktif" },
  { value: "suspended", label: "Askıda" },
  { value: "admin", label: "Süper admin" },
];

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");

function lastSeen(iso: string | null) {
  if (!iso) return "Hiç";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 60) return `${Math.max(mins, 1)} dk önce`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} sa önce`;
  return `${Math.round(mins / 1440)} gün önce`;
}

export function AdminUsersTable({ users, currentUserId, total }: { users: AdminUserRow[]; currentUserId: string; total: number }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [temp, setTemp] = useState<{ email: string; password: string } | null>(null);

  const visible = useMemo(() => {
    const needle = fold(q.trim());
    return users.filter((u) => {
      if (status === "active" && !u.isActive) return false;
      if (status === "suspended" && u.isActive) return false;
      if (status === "admin" && !u.isSuperAdmin) return false;
      if (!needle) return true;
      return [u.name, u.email, ...u.companies.map((c) => c.name)].some((s) => fold(s).includes(needle));
    });
  }, [users, q, status]);

  const run = (id: string, fn: () => Promise<{ error?: string; success?: boolean }>, ok: string) => {
    setBusy(id);
    startTransition(async () => {
      const res = await fn();
      setBusy(null);
      if (res.error) toast.error(res.error);
      else {
        toast.success(ok);
        router.refresh();
      }
    });
  };

  const resetPassword = (u: AdminUserRow) => {
    setBusy(u.id);
    startTransition(async () => {
      const res = await resetPasswordAction(u.id);
      setBusy(null);
      if (res.error || !res.tempPassword) {
        toast.error(res.error ?? "Şifre üretilemedi");
        return;
      }
      setTemp({ email: res.email ?? u.email, password: res.tempPassword });
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle className="text-base">
          Kullanıcılar <span className="text-sm font-normal text-muted-foreground">({visible.length} / {total})</span>
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ad, e-posta veya şirket ara"
              aria-label="Kullanıcı ara"
              className="h-9 w-64 pl-8"
            />
          </div>
          <LayoutGroup id="admin-user-filter">
            <div role="tablist" aria-label="Durum filtresi" className="flex rounded-lg bg-muted p-0.5">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={status === f.value}
                  onClick={() => setStatus(f.value)}
                  className={cn(
                    "relative rounded-md px-3 py-1 text-xs font-medium transition-colors",
                    status === f.value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {status === f.value && <motion.span layoutId="admin-user-pill" className="absolute inset-0 rounded-md bg-background shadow-sm" />}
                  <span className="relative">{f.label}</span>
                </button>
              ))}
            </div>
          </LayoutGroup>
        </div>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[56rem] text-sm" data-testid="admin-users">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 font-medium">Kullanıcı</th>
              <th className="py-2 font-medium">Şirketler</th>
              <th className="py-2 font-medium">Durum</th>
              <th className="py-2 font-medium">Son görülme</th>
              <th className="py-2 text-right font-medium">İşlemler</th>
            </tr>
          </thead>
          <motion.tbody layout>
            <AnimatePresence initial={false} mode="popLayout">
              {visible.map((u) => {
                const self = u.id === currentUserId;
                const disabled = self || (pending && busy === u.id);
                return (
                  <motion.tr
                    key={u.id}
                    layout
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    data-email={u.email}
                    className="border-b last:border-0"
                  >
                    <td className="py-2.5 pr-3">
                      <p className="font-medium">
                        {u.name} {self && <span className="text-xs font-normal text-muted-foreground">(siz)</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </td>
                    <td className="py-2.5 pr-3 text-xs">
                      {u.companies.length === 0
                        ? "—"
                        : u.companies.map((c) => (
                            <span key={c.id} className="mr-1 mb-1 inline-block rounded bg-muted px-1.5 py-0.5">
                              {c.name} · {COMPANY_TYPE_META[c.type].short}
                            </span>
                          ))}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap gap-1">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs font-medium",
                            u.isActive ? "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300" : "bg-rose-500/12 text-rose-800 dark:text-rose-300",
                          )}
                        >
                          {u.isActive ? "Aktif" : "Askıda"}
                        </span>
                        {u.isSuperAdmin && <span className="rounded-full bg-primary/12 px-2 py-0.5 text-xs font-medium text-primary">Süper admin</span>}
                        {u.mustChangePassword && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-300">Şifre değişimi bekliyor</span>}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-muted-foreground">{lastSeen(u.lastSeenAt)}</td>
                    <td className="py-2.5">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={disabled}
                          title={u.isActive ? "Askıya al" : "Aktifleştir"}
                          onClick={() =>
                            run(u.id, () => setUserFlagsAction(u.id, { isActive: !u.isActive }), u.isActive ? `${u.email} askıya alındı` : `${u.email} aktifleştirildi`)
                          }
                        >
                          {u.isActive ? <UserXIcon /> : <UserCheckIcon />}
                          {u.isActive ? "Askıya al" : "Aktifleştir"}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={disabled} title="Geçici şifre üret" onClick={() => resetPassword(u)}>
                          <KeyRoundIcon /> Geçici şifre
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={disabled}
                          title={u.isSuperAdmin ? "Süper admin yetkisini al" : "Süper admin yap"}
                          onClick={() =>
                            run(
                              u.id,
                              () => setUserFlagsAction(u.id, { isSuperAdmin: !u.isSuperAdmin }),
                              u.isSuperAdmin ? "Süper admin yetkisi kaldırıldı" : "Süper admin yetkisi verildi",
                            )
                          }
                        >
                          {u.isSuperAdmin ? <ShieldOffIcon /> : <ShieldCheckIcon />}
                          {u.isSuperAdmin ? "Yetkiyi al" : "Admin yap"}
                        </Button>
                      </div>
                    </td>
                  </motion.tr>
                );
              })}
            </AnimatePresence>
          </motion.tbody>
        </table>
        {visible.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Eşleşen kullanıcı yok.</p>}
      </CardContent>

      <Dialog open={!!temp} onOpenChange={(o) => !o && setTemp(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Geçici şifre oluşturuldu</DialogTitle>
            <DialogDescription>
              {temp?.email} için. Bu şifre yalnızca şimdi gösterilir; kullanıcı ilk girişte yeni şifre belirlemek zorundadır ve açık oturumları sonlandırıldı.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3">
            <code className="flex-1 font-mono text-lg tracking-wider" data-testid="temp-password">
              {temp?.password}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => temp && navigator.clipboard.writeText(temp.password).then(() => toast.success("Kopyalandı"))}
            >
              <CopyIcon /> Kopyala
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setTemp(null)}>Tamam</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
