/**
 * V2.1-B3 · Tekrarlayan faturalar (abonelik / düzenli fatura).
 *
 * Üretim idempotenttir: bir dönem, şablonun `nextRunDate` değeri koşullu güncellemeyle (compare-and-set)
 * "sahiplenilerek" üretilir. Aynı anda açılan iki sayfa / iki sunucu aynı dönemi iki kez üretemez;
 * fatura oluşturma başarısız olursa `nextRunDate` geri alınır ve hata raporlanır.
 * Faturalar mevcut `createInvoice` (+ `autoApprove` ise `updateInvoiceStatus`) üzerinden üretilir;
 * vergi hesapları, numaralandırma ve doğrulamalar normal faturalarla aynıdır.
 */
import type { RecurringInvoice } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, type CurrencyCode } from "@/lib/money";
import { dateOnlyToDate, todayIstanbul } from "@/lib/validations/common";
import { invoiceLineSchema, invoiceSchema } from "@/lib/validations/invoice";
import { recurringInvoiceSchema } from "@/lib/validations/recurring-invoice";
import {
  addDays,
  advanceRunDate,
  dueRuns,
  periodLabel,
  purchaseInvoiceNumber,
  resumeRunDate,
  type RecurringFrequency,
} from "@/lib/recurring/schedule";
import { calculateInvoice } from "./tax-engine";
import { authorize, parseOrThrow, type Actor } from "./context";
import { getTcmbRates } from "./exchange-rate.service";
import { createInvoice, updateInvoiceStatus } from "./invoice.service";

export type RecurringInvoiceDTO = {
  id: string;
  name: string;
  contact: { id: string; name: string };
  direction: "SATIS" | "ALIS";
  invoiceType: "E_FATURA" | "E_ARSIV" | "IHRACAT" | "PROFORMA";
  currency: CurrencyCode;
  frequency: RecurringFrequency;
  anchorDay: number;
  nextRunDate: string;
  endDate: string | null;
  dueDays: number | null;
  autoApprove: boolean;
  isActive: boolean;
  status: "ACTIVE" | "PAUSED" | "ENDED";
  isDue: boolean;
  /** Kalemlerden hesaplanan tutarlar (fatura para biriminde) */
  grandTotal: string;
  payableTotal: string;
  itemCount: number;
  generatedCount: number;
  lastGeneratedAt: string | null;
  lastInvoiceId: string | null;
  notes: string | null;
};

export type GeneratedInvoice = { templateId: string; templateName: string; runDate: string; invoiceId: string; approved: boolean; warning?: string };
export type GenerationError = { templateId: string; templateName: string; runDate: string; message: string };
export type GenerationResult = { generated: GeneratedInvoice[]; errors: GenerationError[] };

const iso = (d: Date) => d.toISOString().slice(0, 10);

function totalsOf(items: unknown) {
  const parsed = Array.isArray(items) ? items.map((l) => invoiceLineSchema.safeParse(l)) : [];
  if (!parsed.length || parsed.some((p) => !p.success)) return { grandTotal: "0.00", payableTotal: "0.00" };
  const t = calculateInvoice({ lines: parsed.map((p) => p.data!), stopajRate: "0" });
  return { grandTotal: t.grandTotal.toFixed(2), payableTotal: t.payableTotal.toFixed(2) };
}

function toDTO(r: RecurringInvoice & { contact: { id: string; name: string } }, today: string): RecurringInvoiceDTO {
  const next = iso(r.nextRunDate);
  const end = r.endDate ? iso(r.endDate) : null;
  const ended = !r.isActive && !!end && next > end;
  return {
    id: r.id,
    name: r.name,
    contact: r.contact,
    direction: r.direction,
    invoiceType: r.invoiceType,
    currency: r.currency,
    frequency: r.frequency,
    anchorDay: r.anchorDay,
    nextRunDate: next,
    endDate: end,
    dueDays: r.dueDays,
    autoApprove: r.autoApprove,
    isActive: r.isActive,
    status: r.isActive ? "ACTIVE" : ended ? "ENDED" : "PAUSED",
    isDue: r.isActive && next <= today,
    ...totalsOf(r.itemsJson),
    itemCount: Array.isArray(r.itemsJson) ? r.itemsJson.length : 0,
    generatedCount: r.generatedCount,
    lastGeneratedAt: r.lastGeneratedAt?.toISOString() ?? null,
    lastInvoiceId: r.lastInvoiceId,
    notes: r.notes,
  };
}

const include = { contact: { select: { id: true, name: true } } } as const;

export async function listRecurringInvoices(actor: Actor): Promise<RecurringInvoiceDTO[]> {
  await authorize(actor, "read");
  const rows = await prisma.recurringInvoice.findMany({
    where: { companyId: actor.companyId },
    include,
    orderBy: [{ isActive: "desc" }, { nextRunDate: "asc" }],
  });
  const today = todayIstanbul();
  return rows.map((r) => toDTO(r, today));
}

async function getOwned(actor: Actor, id: string) {
  const r = await prisma.recurringInvoice.findFirst({ where: { id, companyId: actor.companyId }, include });
  if (!r) throw new ServiceError("NOT_FOUND", "Tekrarlayan fatura şablonu bulunamadı.");
  return r;
}

export async function getRecurringInvoice(actor: Actor, id: string): Promise<RecurringInvoiceDTO> {
  await authorize(actor, "read");
  return toDTO(await getOwned(actor, id), todayIstanbul());
}

export async function createRecurringInvoice(actor: Actor, input: unknown): Promise<RecurringInvoiceDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(recurringInvoiceSchema, input);

  const contact = await prisma.contact.findFirst({ where: { id: d.contactId, companyId: actor.companyId, deletedAt: null } });
  if (!contact) throw new ServiceError("NOT_FOUND", "Cari bulunamadı.", { contactId: ["Cari bulunamadı"] });
  const allowed = d.direction === "SATIS" ? ["MUSTERI", "HER_IKISI"] : ["TEDARIKCI", "HER_IKISI"];
  if (!allowed.includes(contact.type)) {
    throw new ServiceError("VALIDATION", "Cari tipi fatura yönüyle uyumlu değil.", {
      contactId: [d.direction === "SATIS" ? "Satış için müşteri seçin" : "Alış için tedarikçi seçin"],
    });
  }
  // Üretimde patlamaması için fatura kurallarını (e-Fatura / e-Arşiv, ihracat KDV'si …) şimdiden uygula.
  parseOrThrow(invoiceSchema, {
    direction: d.direction,
    type: d.invoiceType,
    contactId: d.contactId,
    issueDate: d.startDate,
    currency: d.currency,
    exchangeRate: d.currency === "TRY" ? undefined : "1",
    invoiceNumber: d.direction === "ALIS" ? "KONTROL" : undefined,
    items: d.items,
  });
  if (d.direction === "SATIS" && d.invoiceType === "E_ARSIV" && contact.isEInvoiceUser) {
    throw new ServiceError("VALIDATION", "Alıcı e-Fatura mükellefi; e-Fatura seçin.", { invoiceType: ["Alıcı e-Fatura mükellefi"] });
  }
  if (d.direction === "SATIS" && d.invoiceType === "E_FATURA" && !contact.isEInvoiceUser) {
    throw new ServiceError("VALIDATION", "Alıcı e-Fatura mükellefi değil; e-Arşiv seçin.", { invoiceType: ["Alıcı e-Fatura mükellefi değil"] });
  }

  const created = await prisma.recurringInvoice.create({
    data: {
      companyId: actor.companyId,
      contactId: contact.id,
      name: d.name,
      direction: d.direction,
      invoiceType: d.invoiceType,
      currency: d.currency,
      frequency: d.frequency,
      anchorDay: Number(d.startDate.slice(8, 10)),
      nextRunDate: dateOnlyToDate(d.startDate),
      endDate: d.endDate ? dateOnlyToDate(d.endDate) : null,
      dueDays: d.dueDays,
      autoApprove: d.autoApprove,
      itemsJson: d.items as object[],
      notes: d.notes,
      createdById: actor.userId,
    },
    include,
  });
  return toDTO(created, todayIstanbul());
}

/** Duraklat / devam ettir. Devam ederken geçmiş dönemler atlanır (duraklatılan dönem faturalanmaz). */
export async function setRecurringInvoiceActive(actor: Actor, id: string, active: boolean): Promise<RecurringInvoiceDTO> {
  await authorize(actor, "write");
  const r = await getOwned(actor, id);
  const today = todayIstanbul();
  let next = iso(r.nextRunDate);
  if (active) {
    next = resumeRunDate(next, r.frequency, r.anchorDay, today);
    if (r.endDate && next > iso(r.endDate)) throw new ServiceError("CONFLICT", "Şablonun bitiş tarihi geçmiş; yeni bir şablon oluşturun.");
  }
  const updated = await prisma.recurringInvoice.update({
    where: { id: r.id },
    data: { isActive: active, nextRunDate: dateOnlyToDate(next) },
    include,
  });
  return toDTO(updated, today);
}

export async function deleteRecurringInvoice(actor: Actor, id: string) {
  await authorize(actor, "write");
  const r = await getOwned(actor, id);
  await prisma.recurringInvoice.delete({ where: { id: r.id } });
  return { id: r.id, deleted: true };
}

// -----------------------------------------------------------------------------
// Üretim
// -----------------------------------------------------------------------------

type Template = RecurringInvoice & { contact: { id: string; name: string } };

/**
 * Tek dönem üretir. `runDate` şablonun mevcut `nextRunDate`'i olmalıdır; `issueDate` faturanın tarihi
 * (normalde runDate; "Şimdi Üret" ile erken üretimde bugün).
 */
async function generateOne(actor: Actor, t: Template, runDate: string, issueDate: string, rates: Awaited<ReturnType<typeof getTcmbRates>>["rates"]) {
  const next = advanceRunDate(runDate, t.frequency, t.anchorDay);
  const finished = !!t.endDate && next > iso(t.endDate);

  // 1) Dönemi sahiplen (compare-and-set): başka bir istek önce davrandıysa 0 satır güncellenir.
  const claim = await prisma.recurringInvoice.updateMany({
    where: { id: t.id, companyId: actor.companyId, isActive: true, nextRunDate: dateOnlyToDate(runDate) },
    data: { nextRunDate: dateOnlyToDate(next), isActive: !finished },
  });
  if (claim.count === 0) return null;

  try {
    // 2) Faturayı normal akıştan üret
    const note = [t.notes, `Tekrarlayan fatura: ${t.name} · ${periodLabel(runDate, t.frequency)}`].filter(Boolean).join(" · ").slice(0, 1000);
    const inv = await createInvoice(actor, {
      direction: t.direction,
      type: t.invoiceType,
      contactId: t.contactId,
      issueDate,
      dueDate: t.dueDays !== null ? addDays(issueDate, t.dueDays) : undefined,
      currency: t.currency,
      exchangeRate: t.currency === "TRY" ? undefined : rates[t.currency].buying,
      invoiceNumber: t.direction === "ALIS" ? purchaseInvoiceNumber(t.id, runDate) : undefined,
      notes: note,
      items: t.itemsJson,
    });

    let approved = false;
    let warning: string | undefined;
    if (t.autoApprove) {
      try {
        await updateInvoiceStatus(actor, inv.id, { status: "ONAYLANDI" });
        approved = true;
      } catch (e) {
        warning = `Taslak olarak bırakıldı: ${e instanceof ServiceError ? e.message : "onay başarısız"}`;
      }
    }
    await prisma.recurringInvoice.update({
      where: { id: t.id },
      data: { lastGeneratedAt: new Date(), lastInvoiceId: inv.id, generatedCount: { increment: 1 } },
    });
    return { invoiceId: inv.id, approved, warning, next, finished };
  } catch (e) {
    // 3) Geri al: dönem tekrar üretilebilir kalsın
    await prisma.recurringInvoice.updateMany({
      where: { id: t.id, nextRunDate: dateOnlyToDate(next) },
      data: { nextRunDate: dateOnlyToDate(runDate), isActive: true },
    });
    throw e;
  }
}

async function runTemplate(actor: Actor, t: Template, today: string, rates: Awaited<ReturnType<typeof getTcmbRates>>["rates"], result: GenerationResult) {
  const plan = dueRuns(
    { nextRunDate: iso(t.nextRunDate), frequency: t.frequency, anchorDay: t.anchorDay, endDate: t.endDate ? iso(t.endDate) : null },
    today,
  );
  for (const runDate of plan.runs) {
    try {
      const g = await generateOne(actor, t, runDate, runDate, rates);
      if (!g) return; // başka bir istek üretiyor
      result.generated.push({ templateId: t.id, templateName: t.name, runDate, invoiceId: g.invoiceId, approved: g.approved, warning: g.warning });
    } catch (e) {
      result.errors.push({ templateId: t.id, templateName: t.name, runDate, message: e instanceof ServiceError ? e.message : "Fatura üretilemedi" });
      return;
    }
  }
  // Bitiş tarihi geçmiş ama günü gelmiş dönem kalmamışsa şablonu kapat
  if (plan.finished && plan.runs.length === 0) {
    await prisma.recurringInvoice.updateMany({ where: { id: t.id, isActive: true }, data: { isActive: false } });
  }
}

/**
 * Günü gelen tüm aktif şablonları üretir (sayfa açılışında çağrılır). VIEWER ve denetim görünümünde
 * hiçbir şey yapmaz. Ağ çağrısı (TCMB kuru) yalnızca dövizli şablon varsa yapılır.
 */
export async function runDueRecurringInvoices(actor: Actor): Promise<GenerationResult> {
  const result: GenerationResult = { generated: [], errors: [] };
  if (actor.audit) return result;
  const member = await authorize(actor, "read");
  if (member.role === "VIEWER") return result;

  const today = todayIstanbul();
  const due = await prisma.recurringInvoice.findMany({
    where: { companyId: actor.companyId, isActive: true, nextRunDate: { lte: dateOnlyToDate(today) } },
    include,
    orderBy: { nextRunDate: "asc" },
    take: 50,
  });
  if (!due.length) return result;
  const rates = due.some((t) => t.currency !== "TRY") ? (await getTcmbRates()).rates : ({} as never);
  for (const t of due) await runTemplate(actor, t, today, rates, result);
  return result;
}

/**
 * "Şimdi Üret": günü gelmişse kaçırılan dönemleri üretir; gelmemişse sıradaki dönemin faturasını
 * bugünün tarihiyle hemen keser ve takvimi bir dönem ilerletir.
 */
export async function generateRecurringInvoiceNow(actor: Actor, id: string): Promise<GenerationResult> {
  await authorize(actor, "write");
  const t = await getOwned(actor, id);
  if (!t.isActive) throw new ServiceError("CONFLICT", "Şablon duraklatılmış; önce devam ettirin.");
  const today = todayIstanbul();
  const rates = t.currency !== "TRY" ? (await getTcmbRates()).rates : ({} as never);
  const result: GenerationResult = { generated: [], errors: [] };

  const next = iso(t.nextRunDate);
  if (next <= today) {
    await runTemplate(actor, t, today, rates, result);
  } else {
    try {
      const g = await generateOne(actor, t, next, today, rates);
      if (g) result.generated.push({ templateId: t.id, templateName: t.name, runDate: next, invoiceId: g.invoiceId, approved: g.approved, warning: g.warning });
    } catch (e) {
      result.errors.push({ templateId: t.id, templateName: t.name, runDate: next, message: e instanceof ServiceError ? e.message : "Fatura üretilemedi" });
    }
  }
  if (result.errors.length && !result.generated.length) {
    throw new ServiceError("VALIDATION", `Fatura üretilemedi: ${result.errors[0].message}`);
  }
  return result;
}

/** Şablon listesinin üst özeti: aktif sayısı ve önümüzdeki 30 günün beklenen tutarı (TL dışı ayrı). */
export function summarizeRecurring(items: RecurringInvoiceDTO[], today: string) {
  const horizon = addDays(today, 30);
  const active = items.filter((i) => i.status === "ACTIVE");
  const upcoming = active.filter((i) => i.direction === "SATIS" && i.nextRunDate <= horizon && i.currency === "TRY");
  return {
    activeCount: active.length,
    dueCount: active.filter((i) => i.isDue).length,
    upcomingSalesTry: upcoming.reduce((s, i) => s.plus(i.payableTotal), new Decimal(0)).toFixed(2),
  };
}
