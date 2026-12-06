/**
 * V3-1 · CRM & teklif yönetimi.
 *
 * Teklif kalemleri fatura satırı kurallarıyla doğrulanır ve aynı vergi motoruyla hesaplanır; böylece kabul edilen
 * teklif kayıpsız olarak taslak satış faturasına dönüşür (`convertProposalToInvoice`). Dönüşüm idempotenttir:
 * teklif önce `convertedAt` alanı koşullu güncellemeyle (compare-and-set) kilitlenir, fatura oluşturma başarısız
 * olursa kilit geri alınır. Bağlı taslak fatura silinirse `convertedInvoiceId` boşalır ve teklif yeniden
 * dönüştürülebilir. "Süresi doldu" (EXPIRED) durumu geçerlilik tarihinden türetilir.
 */
import { Prisma, type Proposal, type ProposalItem } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { round2, toDecimal, type CurrencyCode } from "@/lib/money";
import { dateOnlyToDate, todayIstanbul } from "@/lib/validations/common";
import { proposalSchema, proposalStatusSchema } from "@/lib/validations/proposal";
import {
  conversionError,
  effectiveProposalStatus,
  nextProposalNo,
  proposalFunnel,
  transitionError,
  type ProposalFunnel,
  type ProposalStatus,
} from "@/lib/proposals/rules";
import { daysBetween } from "@/lib/documents/expiry";
import { calculateInvoice } from "./tax-engine";
import { authorize, parseOrThrow, type Actor } from "./context";
import { getCompanyProfile, type CompanyProfile } from "./company.service";
import { getTcmbRates } from "./exchange-rate.service";
import { createInvoice } from "./invoice.service";
import { resolveProjectId } from "./project-link";

export type ProposalListItem = {
  id: string;
  proposalNo: string;
  title: string;
  contact: { id: string; name: string };
  project: { id: string; name: string } | null;
  /** Etkin durum (geçerlilik tarihi geçen açık teklif EXPIRED) */
  status: ProposalStatus;
  issueDate: string;
  validUntil: string;
  /** Geçerlilik bitişine kalan gün (negatif: geçti) */
  daysLeft: number;
  currency: CurrencyCode;
  exchangeRate: string;
  subtotal: string;
  vatTotal: string;
  grandTotal: string;
  grandTotalTry: string;
  convertedInvoice: { id: string; invoiceNumber: string | null; status: string } | null;
  createdAt: string;
};

export type ProposalItemDTO = {
  id: string;
  name: string;
  description: string | null;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountRate: string;
  vatRate: number;
  vatExemptionCode: string | null;
  tevkifatCode: string | null;
  lineSubtotal: string;
  vatAmount: string;
  lineTotal: string;
};

export type ProposalDetail = ProposalListItem & {
  discountTotal: string;
  notes: string | null;
  sentAt: string | null;
  decidedAt: string | null;
  items: ProposalItemDTO[];
  vatBreakdown: { vatRate: number; base: string; vatAmount: string }[];
  customer: {
    name: string;
    taxIdType: string | null;
    taxNumber: string | null;
    taxOffice: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    district: string | null;
    city: string | null;
  };
  company: CompanyProfile;
};

const fix2 = (v: { toString(): string }) => toDecimal(v).toFixed(2);
const iso = (d: Date) => d.toISOString().slice(0, 10);

const listInclude = {
  contact: { select: { id: true, name: true } },
  project: { select: { id: true, name: true } },
  convertedInvoice: { select: { id: true, invoiceNumber: true, status: true } },
} satisfies Prisma.ProposalInclude;

type ListRow = Proposal & Prisma.ProposalGetPayload<{ include: typeof listInclude }>;

function toListItem(p: ListRow, today: string): ProposalListItem {
  const validUntil = iso(p.validUntil);
  return {
    id: p.id,
    proposalNo: p.proposalNo,
    title: p.title,
    contact: p.contact,
    project: p.project,
    status: effectiveProposalStatus(p.status, validUntil, today),
    issueDate: iso(p.issueDate),
    validUntil,
    daysLeft: daysBetween(today, validUntil),
    currency: p.currency,
    exchangeRate: toDecimal(p.exchangeRate).toFixed(),
    subtotal: fix2(p.subtotal),
    vatTotal: fix2(p.vatTotal),
    grandTotal: fix2(p.grandTotal),
    grandTotalTry: round2(toDecimal(p.grandTotal).mul(toDecimal(p.exchangeRate))).toFixed(2),
    convertedInvoice: p.convertedInvoice,
    createdAt: p.createdAt.toISOString(),
  };
}

function itemToDTO(i: ProposalItem): ProposalItemDTO {
  return {
    id: i.id,
    name: i.name,
    description: i.description,
    quantity: toDecimal(i.quantity).toFixed(),
    unit: i.unit,
    unitPrice: fix2(i.unitPrice),
    discountRate: toDecimal(i.discountRate).toFixed(),
    vatRate: toDecimal(i.vatRate).toNumber(),
    vatExemptionCode: i.vatExemptionCode,
    tevkifatCode: i.tevkifatCode,
    lineSubtotal: fix2(i.lineSubtotal),
    vatAmount: fix2(i.vatAmount),
    lineTotal: fix2(i.lineTotal),
  };
}

// -----------------------------------------------------------------------------
// Sorgular
// -----------------------------------------------------------------------------

export type ProposalListQuery = { status?: string };

export async function listProposals(actor: Actor, query: ProposalListQuery = {}): Promise<{ items: ProposalListItem[]; funnel: ProposalFunnel }> {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const rows = await prisma.proposal.findMany({
    where: { companyId: actor.companyId },
    include: listInclude,
    orderBy: [{ issueDate: "desc" }, { proposalNo: "desc" }],
    take: 500,
  });
  const all = rows.map((r) => toListItem(r, today));
  const funnel = proposalFunnel(
    all.map((p) => ({ status: p.status, validUntil: p.validUntil, grandTotalTry: p.grandTotalTry, converted: !!p.convertedInvoice })),
    today,
  );
  const status = query.status?.toUpperCase();
  const items = status ? all.filter((p) => p.status === status) : all;
  return { items, funnel };
}

async function findOwned(actor: Actor, id: string) {
  const p = await prisma.proposal.findFirst({
    where: { id, companyId: actor.companyId },
    include: { ...listInclude, items: { orderBy: { sortOrder: "asc" } } },
  });
  if (!p) throw new ServiceError("NOT_FOUND", "Teklif bulunamadı.");
  return p;
}

export async function getProposal(actor: Actor, id: string): Promise<ProposalDetail> {
  await authorize(actor, "read");
  const p = await findOwned(actor, id);
  const [contact, company] = await Promise.all([
    prisma.contact.findUniqueOrThrow({ where: { id: p.contactId } }),
    getCompanyProfile(actor.companyId),
  ]);
  const items = p.items.map(itemToDTO);
  const byRate = new Map<number, { base: ReturnType<typeof toDecimal>; vat: ReturnType<typeof toDecimal> }>();
  for (const i of items) {
    const r = byRate.get(i.vatRate) ?? { base: toDecimal("0"), vat: toDecimal("0") };
    byRate.set(i.vatRate, { base: r.base.plus(i.lineSubtotal), vat: r.vat.plus(i.vatAmount) });
  }
  return {
    ...toListItem(p, todayIstanbul()),
    discountTotal: fix2(p.discountTotal),
    notes: p.notes,
    sentAt: p.sentAt?.toISOString() ?? null,
    decidedAt: p.decidedAt?.toISOString() ?? null,
    items,
    vatBreakdown: [...byRate.entries()]
      .sort(([a], [b]) => a - b)
      .map(([vatRate, r]) => ({ vatRate, base: r.base.toFixed(2), vatAmount: r.vat.toFixed(2) })),
    customer: {
      name: contact.name,
      taxIdType: contact.taxIdType,
      taxNumber: contact.taxNumber,
      taxOffice: contact.taxOffice,
      email: contact.email,
      phone: contact.phone,
      address: contact.address,
      district: contact.district,
      city: contact.city,
    },
    company,
  };
}

// -----------------------------------------------------------------------------
// Oluşturma / durum / silme
// -----------------------------------------------------------------------------

export async function createProposal(actor: Actor, input: unknown): Promise<ProposalDetail> {
  await authorize(actor, "write");
  const d = parseOrThrow(proposalSchema, input);

  const contact = await prisma.contact.findFirst({ where: { id: d.contactId, companyId: actor.companyId, deletedAt: null } });
  if (!contact) throw new ServiceError("NOT_FOUND", "Cari bulunamadı.", { contactId: ["Cari bulunamadı"] });
  if (contact.type === "TEDARIKCI") {
    throw new ServiceError("VALIDATION", "Teklif yalnızca müşteri carilere verilir.", { contactId: ["Müşteri seçin"] });
  }
  const projectId = await resolveProjectId(actor.companyId, d.projectId);
  const totals = calculateInvoice({ lines: d.items, stopajRate: "0" });

  const data = {
    companyId: actor.companyId,
    contactId: contact.id,
    projectId,
    title: d.title,
    status: "DRAFT" as const,
    issueDate: dateOnlyToDate(d.issueDate),
    validUntil: dateOnlyToDate(d.validUntil),
    currency: d.currency,
    exchangeRate: d.exchangeRate,
    subtotal: totals.netSubtotal.toFixed(2),
    discountTotal: totals.discountTotal.toFixed(2),
    vatTotal: totals.vatTotal.toFixed(2),
    grandTotal: totals.grandTotal.toFixed(2),
    notes: d.notes,
    createdById: actor.userId,
    items: {
      create: d.items.map((l, i) => {
        const r = totals.lines[i];
        return {
          sortOrder: i,
          name: l.name,
          description: l.description,
          quantity: l.quantity,
          unit: l.unit,
          unitPrice: l.unitPrice,
          discountRate: l.discountRate,
          vatRate: String(l.vatRate),
          vatExemptionCode: l.vatExemptionCode,
          tevkifatCode: l.tevkifatCode,
          lineSubtotal: r.lineSubtotal.toFixed(2),
          vatAmount: r.vatAmount.toFixed(2),
          lineTotal: r.lineTotal.toFixed(2),
        };
      }),
    },
  };

  // Numara: şirket + yıl bazında sıralı. Eşzamanlı oluşturmada benzersizlik ihlali olursa yeniden denenir.
  const year = d.issueDate.slice(0, 4);
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await prisma.proposal.findMany({
      where: { companyId: actor.companyId, proposalNo: { startsWith: `TKL-${year}-` } },
      select: { proposalNo: true },
    });
    try {
      const created = await prisma.proposal.create({
        data: { ...data, proposalNo: nextProposalNo(year, existing.map((e) => e.proposalNo)) },
        select: { id: true },
      });
      return getProposal(actor, created.id);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  throw new ServiceError("CONFLICT", "Teklif numarası atanamadı; lütfen tekrar deneyin.");
}

export async function updateProposalStatus(actor: Actor, id: string, input: unknown): Promise<ProposalDetail> {
  await authorize(actor, "write");
  const { status } = parseOrThrow(proposalStatusSchema, input);
  const p = await findOwned(actor, id);
  const current = effectiveProposalStatus(p.status, iso(p.validUntil), todayIstanbul());
  const err = transitionError(current, status, !!p.convertedInvoiceId);
  if (err) throw new ServiceError("CONFLICT", err);

  const now = new Date();
  // Koşullu güncelleme: arada başka biri durumu değiştirdiyse veya dönüştürdüyse işlem yapılmaz.
  const res = await prisma.proposal.updateMany({
    where: { id: p.id, companyId: actor.companyId, status: p.status, convertedInvoiceId: null },
    data: {
      status,
      ...(status === "SENT" ? { sentAt: now, decidedAt: null } : { decidedAt: now }),
    },
  });
  if (res.count === 0) throw new ServiceError("CONFLICT", "Teklif bu arada güncellendi; sayfayı yenileyin.");
  return getProposal(actor, p.id);
}

export async function deleteProposal(actor: Actor, id: string) {
  await authorize(actor, "write");
  const p = await findOwned(actor, id);
  if (p.convertedInvoiceId) {
    throw new ServiceError("CONFLICT", "Faturaya dönüştürülmüş teklif silinemez; önce bağlı taslak faturayı silin.");
  }
  await prisma.proposal.delete({ where: { id: p.id } });
  return { id: p.id, deleted: true };
}

// -----------------------------------------------------------------------------
// Tek tıkla faturaya dönüştürme
// -----------------------------------------------------------------------------

/** Bu süreden eski ve faturası bağlanmamış kilit "yarım kalmış" sayılır (ör. sunucu çökmesi). */
const STALE_CLAIM_MS = 2 * 60_000;

export async function convertProposalToInvoice(actor: Actor, id: string): Promise<{ invoiceId: string; proposalId: string; proposalNo: string }> {
  await authorize(actor, "write");
  const p = await findOwned(actor, id);
  const status = effectiveProposalStatus(p.status, iso(p.validUntil), todayIstanbul());
  const err = conversionError({ status, converted: !!p.convertedInvoiceId });
  if (err) throw new ServiceError("CONFLICT", err);

  // 1) Teklifi kilitle (compare-and-set): aynı anda gelen ikinci istek 0 satır günceller.
  const claim = await prisma.proposal.updateMany({
    where: {
      id: p.id,
      companyId: actor.companyId,
      status: "ACCEPTED",
      convertedInvoiceId: null,
      OR: [{ convertedAt: null }, { convertedAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) } }],
    },
    data: { convertedAt: new Date() },
  });
  if (claim.count === 0) throw new ServiceError("CONFLICT", "Bu teklif zaten faturaya dönüştürülüyor veya dönüştürüldü.");

  try {
    // 2) Normal fatura akışıyla taslak satış faturası (vergi, e-Fatura/e-Arşiv kuralları aynıdır)
    const contact = await prisma.contact.findUniqueOrThrow({ where: { id: p.contactId }, select: { isEInvoiceUser: true } });
    const exchangeRate = p.currency === "TRY" ? undefined : (await getTcmbRates()).rates[p.currency].buying;
    const note = [p.notes, `Teklif ${p.proposalNo}: ${p.title}`].filter(Boolean).join(" · ").slice(0, 1000);
    const inv = await createInvoice(actor, {
      direction: "SATIS",
      type: contact.isEInvoiceUser ? "E_FATURA" : "E_ARSIV",
      contactId: p.contactId,
      issueDate: todayIstanbul(),
      currency: p.currency,
      exchangeRate,
      notes: note,
      projectId: p.projectId,
      items: p.items.map((i) => {
        const d = itemToDTO(i);
        return {
          name: d.name,
          description: d.description,
          quantity: d.quantity,
          unit: d.unit,
          unitPrice: d.unitPrice,
          discountRate: d.discountRate,
          vatRate: d.vatRate,
          vatExemptionCode: d.vatExemptionCode,
          tevkifatCode: d.tevkifatCode,
        };
      }),
    });
    // 3) Teklifi faturaya bağla
    await prisma.proposal.update({ where: { id: p.id }, data: { convertedInvoiceId: inv.id } });
    return { invoiceId: inv.id, proposalId: p.id, proposalNo: p.proposalNo };
  } catch (e) {
    await prisma.proposal.update({ where: { id: p.id }, data: { convertedAt: null } }).catch(() => undefined);
    throw e;
  }
}

/** YERNEX AI bağlamı için kısa özet. */
export async function summarizeProposalsForAi(companyId: string, today: string) {
  const rows = await prisma.proposal.findMany({
    where: { companyId },
    select: { status: true, validUntil: true, grandTotal: true, exchangeRate: true, convertedInvoiceId: true },
    take: 500,
  });
  return proposalFunnel(
    rows.map((r) => ({
      status: r.status,
      validUntil: iso(r.validUntil),
      grandTotalTry: round2(toDecimal(r.grandTotal).mul(toDecimal(r.exchangeRate))),
      converted: !!r.convertedInvoiceId,
    })),
    today,
  );
}
