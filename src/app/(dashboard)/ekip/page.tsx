import type { Metadata } from "next";
import { UsersRoundIcon } from "lucide-react";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/layout/list-toolbar";
import { EmployeeStateBadge, LeaveStatusBadge } from "@/components/finance/status-badges";
import { EmployeeFormDialog } from "@/components/team/employee-form-dialog";
import { LeaveDialog } from "@/components/team/leave-dialog";
import { DeactivateEmployeeButton, LeaveRowActions, PayrollButton } from "@/components/team/team-actions";
import { getActor } from "@/lib/active-company";
import { formatMoney } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { monthLabel } from "@/lib/report-calc";
import { cn } from "@/lib/utils";
import { todayIstanbul } from "@/lib/validations/common";
import { PAYROLL_PARAMS } from "@/lib/team/payroll";
import { listEmployees } from "@/services/team.service";

export const metadata: Metadata = { title: "Ekip & Maliyet" };

export default async function TeamPage() {
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";
  const today = todayIstanbul();
  const { items, leaves, summary } = await listEmployees(actor);
  const active = items.filter((e) => e.isActive);

  return (
    <>
      <PageHeader
        title="Ekip & Maliyet"
        description="Personel, izin takibi ve aylık işveren maliyeti · bordro gideri tek tıkla"
        actions={
          canWrite && (
            <div className="flex flex-wrap items-center gap-2">
              <LeaveDialog employees={active.map((e) => ({ id: e.id, fullName: e.fullName, annualLeaveDays: e.annualLeaveDays, usedLeaveDays: e.usedLeaveDays }))} today={today} />
              <EmployeeFormDialog today={today} />
              <PayrollButton period={summary.period} total={summary.monthlyTeamCost} count={summary.activeCount} existing={summary.payroll} />
            </div>
          )
        }
      />

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="team-kpis">
          <StatCard label="Aylık Toplam Ekip Maliyeti" value={formatMoney(summary.monthlyTeamCost)} hint={`Brüt toplam ${formatMoney(summary.monthlyGross)}`} />
          <StatCard label="Aktif Personel Sayısı" value={String(summary.activeCount)} hint={`${items.length - summary.activeCount} ayrılan`} />
          <StatCard
            label="İzindeki Personeller"
            value={String(summary.onLeaveCount)}
            hint={summary.pendingLeaveCount ? `${summary.pendingLeaveCount} izin talebi onay bekliyor` : "Bekleyen talep yok"}
          />
          <StatCard
            label={`${monthLabel(summary.period, true)} Bordro Gideri`}
            value={summary.payroll ? formatMoney(summary.payroll.amount) : "Oluşturulmadı"}
            hint={summary.payroll ? "Giderlere işlendi" : "Ay sonu maaş gideri henüz yazılmadı"}
            tone={summary.payroll ? "success" : undefined}
          />
        </div>

        {items.length === 0 ? (
          <Card className="grid place-items-center gap-3 px-6 py-20 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-muted">
              <UsersRoundIcon className="size-5 text-muted-foreground" />
            </span>
            <div className="space-y-1">
              <p className="font-medium">Henüz personel yok</p>
              <p className="text-sm text-muted-foreground">Personel ekleyin; aylık işveren maliyeti, izinler ve maaş gideri buradan yönetilir.</p>
            </div>
          </Card>
        ) : (
          <Card className="py-0">
            <CardHeader className="pt-5">
              <CardTitle className="text-base">Personel Listesi</CardTitle>
            </CardHeader>
            <Table data-testid="employee-table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Personel</TableHead>
                  <TableHead>Durum</TableHead>
                  <TableHead className="hidden text-right 2xl:table-cell">Brüt</TableHead>
                  <TableHead className="text-right">Tahmini Net</TableHead>
                  <TableHead className="text-right">İşveren Maliyeti</TableHead>
                  <TableHead className="text-right">İzin kalan</TableHead>
                  {canWrite && <TableHead className="pr-6" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((e) => (
                  <TableRow key={e.id} className={cn(!e.isActive && "opacity-60")} data-testid="employee-row">
                    <TableCell className="pl-6">
                      <div className="font-medium">{e.fullName}</div>
                      <div className="text-xs text-muted-foreground">
                        {[e.roleTitle, e.department, e.employmentTypeLabel].filter(Boolean).join(" · ")} · giriş {formatDateTr(e.startDate)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <EmployeeStateBadge isActive={e.isActive} onLeave={e.onLeaveToday} />
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums 2xl:table-cell">{formatMoney(e.grossSalary)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(e.netSalary)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatMoney(e.employerCost)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {e.remainingLeaveDays} / {e.annualLeaveDays} gün
                    </TableCell>
                    {canWrite && <TableCell className="pr-6 text-right">{e.isActive && <DeactivateEmployeeButton id={e.id} name={e.fullName} />}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}

        <Card className="py-0">
          <CardHeader className="pt-5">
            <CardTitle className="text-base">İzinler</CardTitle>
          </CardHeader>
          {leaves.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">Kayıtlı izin yok.</p>
          ) : (
            <Table data-testid="leave-table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Personel</TableHead>
                  <TableHead>Tür</TableHead>
                  <TableHead>Tarih</TableHead>
                  <TableHead className="text-right">Gün</TableHead>
                  <TableHead>Durum</TableHead>
                  {canWrite && <TableHead className="pr-6" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {leaves.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="pl-6 font-medium">
                      {l.employeeName}
                      {l.notes && <div className="max-w-64 truncate text-xs font-normal text-muted-foreground">{l.notes}</div>}
                    </TableCell>
                    <TableCell className="text-sm">{l.leaveTypeLabel}</TableCell>
                    <TableCell className="text-sm tabular-nums">
                      {formatDateTr(l.startDate)} – {formatDateTr(l.endDate)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{l.days}</TableCell>
                    <TableCell>
                      <LeaveStatusBadge status={l.status} />
                    </TableCell>
                    {canWrite && (
                      <TableCell className="pr-6">
                        <LeaveRowActions id={l.id} pendingDecision={l.status === "PENDING"} />
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>

        <p className="text-xs text-muted-foreground">
          Net maaş ve işveren maliyeti {PAYROLL_PARAMS.year} parametreleriyle yapılan tahminlerdir (standart ×1,225 · teşvikli ×1,175). Kesin bordro için mali müşavirinize danışın.
        </p>
      </div>
    </>
  );
}
