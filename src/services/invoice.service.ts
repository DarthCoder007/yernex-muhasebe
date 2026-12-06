import { randomUUID } from "node:crypto";
import { Prisma, type Invoice, type InvoiceItem } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, round2, toDecimal, type CurrencyCode } from "@/lib/money";
import { todayIstanbul } from "@/lib/validations/common";
import {
  invoiceListQuerySchema,
  invoiceSchema,
  invoiceStatusSchema,
  paymentSchema,
  type InvoiceListQuery,
} from "@/lib/validations/invoice";
import { calculateInvoice } from "./tax-engine";
import { authorize, parseOrThrow, type Actor } from "./context";
import { resolveProjectId } from "./project-link";
import { getCompanyProfile, type CompanyProfile } from "./company.service";
import { getTcmbRates } from "./exchange-rate.service";
import { recordPaymentTx, TX_OPTIONS, type DocumentPaymentParams, type TransactionDTO } from "./transaction.service";

// -----------------------------------------------------------------------------
// DTO'lar
// -----------------------------------------------------------------------------

type InvoiceStatus = Invoice["status"];

export type InvoiceListItem = {
  id: string;
  direction: Invoice["direction"];
  type: Invoice["type"];
  status: InvoiceStatus;
  invoiceNumber: string | null;
  series: string | null;
  issueDate: string;
  dueDate: string | null;
  currency: CurrencyCode;
  grandTotal: string;
  payableTotal: string;
  paidAmount: string;
  remaining: string;
  /** > 0: vadesi geçmiş gün sayısı; ≤ 0: vadeye kalan gün (yalnız açık faturalar). */
  dueInDays: number | null;
  contact: { id: string; name: string };
};

export type InvoiceItemDTO = {
  id: string;
  sortOrder: number;
  name: string;
  description: string | null;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountRate: string;
  discountAmount: string;
  vatRate: number;
  vatExemptionCode: string | null;
  tevkifatRate: string;
  tevkifatCode: string | null;
  lineSubtotal: string;
  vatAmount: string;
  tevkifatAmount: string;
  lineTotal: string;
};

export type InvoicePaymentDTO = {
  allocationId: string;
  amount: string; // belge para biriminde
  transaction: Pick<TransactionDTO, "id" | "type" | "transactionDate" | "amount" | "currency" | "referenceNo" | "description"> & {
    account: { id: string; name: string };
  };
};

export type InvoiceDetail = InvoiceListItem & {
  ettn: string | null;
  exchangeRate: string;
  subtotal: string;
  discountTotal: string;
  netSubtotal: string;
  vatTotal: string;
  tevkifatTotal: string;
  stopajRate: string;
  stopajTotal: string;
  grandTotalTry: string;
  notes: string | null;
  cancelledAt: string | null;
  createdAt: string;
  /** V3 · bağlı proje ve (tekliften dönüştürüldüyse) kaynak teklif */
  project: { id: string; name: string } | null;
  fromProposal: { id: string; proposalNo: string } | null;
  items: InvoiceItemDTO[];
  vatBreakdown: { vatRate: number; base: string; vatAmount: string; tevkifatAmount: string }[];
  payments: InvoicePaymentDTO[];
  contact: {
    id: string;
    name: string;
    taxIdType: string | null;
    taxNumber: string | null;
    taxOffice: string | null;
    isEInvoiceUser: boolean;
    email: string | null;
    phone: string | null;
    address: string | null;
    district: string | null;
    city: string | null;
    country: string;
  };
  company: CompanyProfile;
};

const OPEN_STATUSES: InvoiceStatus[] = ["ONAYLANDI", "KISMI_ODENDI"];
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const fix2 = (v: { toString(): string }) => toDecimal(v).toFixed(2);

function daysBetween(fromIso: string, toIso: string) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

function toListItem(inv: Invoice & { contact: { id: string; name: string } }, today = todayIstanbul()): InvoiceListItem {
  const remaining = toDecimal(inv.payableTotal).minus(toDecimal(inv.paidAmount));
  const open = OPEN_STATUSES.includes(inv.status) && inv.type !== "PROFORMA";
  return {
    id: inv.id,
    direction: inv.direction,
    type: inv.type,
    status: inv.status,
    invoiceNumber: inv.invoiceNumber,
    series: inv.series,
    issueDate: dateOnly(inv.issueDate),
    dueDate: inv.dueDate ? dateOnly(inv.dueDate) : null,
    currency: inv.currency,
    grandTotal: fix2(inv.grandTotal),
    payableTotal: fix2(inv.payableTotal),
    paidAmount: fix2(inv.paidAmount),
    remaining: remaining.toFixed(2),
    dueInDays: open && inv.dueDate ? daysBetween(dateOnly(inv.dueDate), today) : null,
    contact: inv.contact,
  };
}

function itemToDTO(i: InvoiceItem): InvoiceItemDTO {
  return {
    id: i.id,
    sortOrder: i.sortOrder,
    name: i.name,
    description: i.description,
    quantity: toDecimal(i.quantity).toFixed(),
    unit: i.unit,
    unitPrice: fix2(i.unitPrice),
    discountRate: toDecimal(i.discountRate).toFixed(),
    discountAmount: fix2(i.discountAmount),
    vatRate: toDecimal(i.vatRate).toNumber(),
    vatExemptionCode: i.vatExemptionCode,
    tevkifatRate: toDecimal(i.tevkifatRate).toFixed(),
    tevkifatCode: i.tevkifatCode,
    lineSubtotal: fix2(i.lineSubtotal),
    vatAmount: fix2(i.vatAmount),
    tevkifatAmount: fix2(i.tevkifatAmount),
    lineTotal: fix2(i.lineTotal),
  };
}

// -----------------------------------------------------------------------------
// Sorgular
// -----------------------------------------------------------------------------

export async function listInvoices(actor: Actor, query: InvoiceListQuery = {}) {
  await authorize(actor, "read");
  const { direction, status, q, page, pageSize } = invoiceListQuerySchema.parse(query);
  const today = todayIstanbul();

  const where: Prisma.InvoiceWhereInput = {
    companyId: actor.companyId,
    direction,
    ...(status === "ACIK" && { status: { in: OPEN_STATUSES }, type: { not: "PROFORMA" } }),
    ...(status === "GECIKMIS" && {
      status: { in: OPEN_STATUSES },
      type: { not: "PROFORMA" },
      dueDate: { lt: new Date(`${today}T00:00:00Z`) },
    }),
    ...(status && status !== "ACIK" && status !== "GECIKMIS" && { status }),
    ...(q && {
      OR: [
        { invoiceNumber: { contains: q.toUpperCase() } },
        { contact: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
  };

  const [total, rows] = await Promise.all([
    prisma.invoice.count({ where }),
    prisma.invoice.findMany({
      where,
      include: { contact: { select: { id: true, name: true } } },
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map((r) => toListItem(r, today)),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** Liste üstü özet: açık bakiye, gecikmiş tutar ve bu ayki toplam (TL karşılığı). */
export async function getInvoiceStats(actor: Actor, direction: "SATIS" | "ALIS") {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [row] = await prisma.$queryRaw<{ open: string | null; overdue: string | null; month: string | null; overdueCount: bigint }[]>(Prisma.sql`
    SELECT
      SUM(CASE WHEN "status" IN ('ONAYLANDI','KISMI_ODENDI') THEN ROUND(("payableTotal" - "paidAmount") * "exchangeRate", 2) END)::text AS open,
      SUM(CASE WHEN "status" IN ('ONAYLANDI','KISMI_ODENDI') AND "dueDate" < ${today}::date
               THEN ROUND(("payableTotal" - "paidAmount") * "exchangeRate", 2) END)::text AS overdue,
      COUNT(*) FILTER (WHERE "status" IN ('ONAYLANDI','KISMI_ODENDI') AND "dueDate" < ${today}::date) AS "overdueCount",
      SUM(CASE WHEN "status" NOT IN ('TASLAK','IPTAL') AND "issueDate" >= ${monthStart}::date THEN "grandTotalTry" END)::text AS month
    FROM "Invoice"
    WHERE "companyId" = ${actor.companyId} AND "direction" = ${direction}::"InvoiceDirection" AND "type" <> 'PROFORMA'
  `);
  return {
    openTry: new Decimal(row?.open ?? 0).toFixed(2),
    overdueTry: new Decimal(row?.overdue ?? 0).toFixed(2),
    overdueCount: Number(row?.overdueCount ?? 0),
    monthTry: new Decimal(row?.month ?? 0).toFixed(2),
  };
}

export async function getInvoice(actor: Actor, id: string): Promise<InvoiceDetail> {
  await authorize(actor, "read");
  const inv = await prisma.invoice.findFirst({
    where: { id, companyId: actor.companyId },
    include: {
      contact: true,
      project: { select: { id: true, name: true } },
      fromProposal: { select: { id: true, proposalNo: true } },
      items: { orderBy: { sortOrder: "asc" } },
      allocations: {
        include: { transaction: { include: { account: { select: { id: true, name: true } } } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!inv) throw new ServiceError("NOT_FOUND", "Fatura bulunamadı.");

  const items = inv.items.map(itemToDTO);
  const breakdown = new Map<number, { base: Decimal; vat: Decimal; tev: Decimal }>();
  for (const i of items) {
    const r = breakdown.get(i.vatRate) ?? { base: new Decimal(0), vat: new Decimal(0), tev: new Decimal(0) };
    breakdown.set(i.vatRate, { base: r.base.plus(i.lineSubtotal), vat: r.vat.plus(i.vatAmount), tev: r.tev.plus(i.tevkifatAmount) });
  }
  const c = inv.contact;

  return {
    ...toListItem(inv),
    ettn: inv.ettn,
    exchangeRate: toDecimal(inv.exchangeRate).toFixed(),
    subtotal: fix2(inv.subtotal),
    discountTotal: fix2(inv.discountTotal),
    netSubtotal: toDecimal(inv.subtotal).minus(toDecimal(inv.discountTotal)).toFixed(2),
    vatTotal: fix2(inv.vatTotal),
    tevkifatTotal: fix2(inv.tevkifatTotal),
    stopajRate: toDecimal(inv.stopajRate).toFixed(),
    stopajTotal: fix2(inv.stopajTotal),
    grandTotalTry: fix2(inv.grandTotalTry),
    notes: inv.notes,
    cancelledAt: inv.cancelledAt?.toISOString() ?? null,
    createdAt: inv.createdAt.toISOString(),
    project: inv.project,
    fromProposal: inv.fromProposal,
    items,
    vatBreakdown: [...breakdown.entries()]
      .sort(([a], [b]) => a - b)
      .map(([vatRate, r]) => ({ vatRate, base: r.base.toFixed(2), vatAmount: r.vat.toFixed(2), tevkifatAmount: r.tev.toFixed(2) })),
    payments: inv.allocations.map((a) => ({
      allocationId: a.id,
      amount: fix2(a.amount),
      transaction: {
        id: a.transaction.id,
        type: a.transaction.type,
        transactionDate: dateOnly(a.transaction.transactionDate),
        amount: fix2(a.transaction.amount),
        currency: a.transaction.currency,
        referenceNo: a.transaction.referenceNo,
        description: a.transaction.description,
        account: a.transaction.account,
      },
    })),
    contact: {
      id: c.id,
      name: c.name,
      taxIdType: c.taxIdType,
      taxNumber: c.taxNumber,
      taxOffice: c.taxOffice,
      isEInvoiceUser: c.isEInvoiceUser,
      email: c.email,
      phone: c.phone,
      address: c.address,
      district: c.district,
      city: c.city,
      country: c.country,
    },
    company: await getCompanyProfile(actor.companyId),
  };
}

// -----------------------------------------------------------------------------
// Oluşturma
// -----------------------------------------------------------------------------

export async function createInvoice(actor: Actor, input: unknown): Promise<{ id: string }> {
  await authorize(actor, "write");
  const d = parseOrThrow(invoiceSchema, input);

  const contact = await prisma.contact.findFirst({
    where: { id: d.contactId, companyId: actor.companyId, deletedAt: null },
  });
  if (!contact) throw new ServiceError("NOT_FOUND", "Cari bulunamadı.", { contactId: ["Cari bulunamadı"] });

  const allowed = d.direction === "SATIS" ? ["MUSTERI", "HER_IKISI"] : ["TEDARIKCI", "HER_IKISI"];
  if (!allowed.includes(contact.type)) {
    throw new ServiceError("VALIDATION", "Cari tipi fatura yönüyle uyumlu değil.", {
      contactId: [d.direction === "SATIS" ? "Satış faturası için müşteri seçin" : "Alış faturası için tedarikçi seçin"],
    });
  }
  // GİB: e-Fatura sistemine kayıtlı alıcıya e-Arşiv, kayıtlı olmayana e-Fatura düzenlenemez.
  if (d.direction === "SATIS" && d.type === "E_ARSIV" && contact.isEInvoiceUser) {
    throw new ServiceError("VALIDATION", "Alıcı e-Fatura mükellefi; e-Arşiv yerine e-Fatura düzenlenmelidir.", {
      type: ["Alıcı e-Fatura mükellefi"],
    });
  }
  if (d.direction === "SATIS" && d.type === "E_FATURA" && !contact.isEInvoiceUser) {
    throw new ServiceError("VALIDATION", "Alıcı e-Fatura mükellefi değil; e-Arşiv fatura düzenlenmelidir.", {
      type: ["Alıcı e-Fatura mükellefi değil"],
    });
  }

  const projectId = await resolveProjectId(actor.companyId, d.projectId);
  const totals = calculateInvoice({ lines: d.items, stopajRate: d.stopajRate });

  try {
    const inv = await prisma.invoice.create({
      data: {
        companyId: actor.companyId,
        contactId: contact.id,
        direction: d.direction,
        type: d.type,
        status: "TASLAK",
        series: d.series,
        invoiceNumber: d.invoiceNumber,
        issueDate: new Date(`${d.issueDate}T00:00:00Z`),
        dueDate: d.dueDate ? new Date(`${d.dueDate}T00:00:00Z`) : null,
        currency: d.currency,
        exchangeRate: d.exchangeRate,
        subtotal: totals.subtotal.toFixed(2),
        discountTotal: totals.discountTotal.toFixed(2),
        vatTotal: totals.vatTotal.toFixed(2),
        tevkifatTotal: totals.tevkifatTotal.toFixed(2),
        stopajRate: totals.stopajRate.toFixed(2),
        stopajTotal: totals.stopajTotal.toFixed(2),
        grandTotal: totals.grandTotal.toFixed(2),
        payableTotal: totals.payableTotal.toFixed(2),
        grandTotalTry: round2(totals.grandTotal.mul(d.exchangeRate)).toFixed(2),
        notes: d.notes,
        projectId,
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
              tevkifatRate: l.tevkifatRate,
              tevkifatCode: l.tevkifatCode,
              vatExemptionCode: l.vatExemptionCode,
              discountAmount: r.discountAmount.toFixed(2),
              lineSubtotal: r.lineSubtotal.toFixed(2),
              vatAmount: r.vatAmount.toFixed(2),
              tevkifatAmount: r.tevkifatAmount.toFixed(2),
              lineTotal: r.lineTotal.toFixed(2),
            };
          }),
        },
      },
      select: { id: true },
    });
    return inv;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new ServiceError("CONFLICT", "Bu tedarikçiden aynı numaralı bir fatura zaten kayıtlı.", {
        invoiceNumber: ["Bu fatura numarası kayıtlı"],
      });
    }
    throw e;
  }
}

// -----------------------------------------------------------------------------
// Durum geçişleri: TASLAK → ONAYLANDI → (KISMI_ODENDI → ODENDI), TASLAK/ONAYLANDI → IPTAL
// -----------------------------------------------------------------------------

export async function updateInvoiceStatus(actor: Actor, id: string, input: unknown) {
  await authorize(actor, "write");
  const { status } = parseOrThrow(invoiceStatusSchema, input);

  return prisma.$transaction(async (tx) => {
    // Satır kilidi: eşzamanlı onay/ödeme/iptal çakışmasın.
    await tx.$queryRaw`SELECT 1 FROM "Invoice" WHERE "id" = ${id} AND "companyId" = ${actor.companyId} FOR UPDATE`;
    const inv = await tx.invoice.findFirst({
      where: { id, companyId: actor.companyId },
      include: { _count: { select: { allocations: true } } },
    });
    if (!inv) throw new ServiceError("NOT_FOUND", "Fatura bulunamadı.");

    if (status === "ONAYLANDI") {
      if (inv.status !== "TASLAK") throw new ServiceError("CONFLICT", "Yalnızca taslak faturalar onaylanabilir.");
      let invoiceNumber = inv.invoiceNumber;
      if (inv.direction === "SATIS") {
        const series = inv.series ?? "FTR";
        const year = dateOnly(inv.issueDate).slice(0, 4);
        const prefix = `${series}${year}`;
        // Aynı seri+yıl için numaralandırmayı serileştir (transaction sonunda kilit kalkar).
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${actor.companyId}:${prefix}`}))`;
        const last = await tx.invoice.findFirst({
          where: { companyId: actor.companyId, direction: "SATIS", invoiceNumber: { startsWith: prefix } },
          orderBy: { invoiceNumber: "desc" },
          select: { invoiceNumber: true },
        });
        const next = last?.invoiceNumber ? Number(last.invoiceNumber.slice(7)) + 1 : 1;
        if (next > 999_999_999) throw new ServiceError("CONFLICT", `${prefix} serisinde numara kalmadı.`);
        invoiceNumber = `${prefix}${String(next).padStart(9, "0")}`;
      }
      const updated = await tx.invoice.update({
        where: { id },
        data: {
          status: "ONAYLANDI",
          invoiceNumber,
          ettn: inv.type !== "PROFORMA" && inv.direction === "SATIS" ? randomUUID() : inv.ettn,
        },
        select: { id: true, status: true, invoiceNumber: true, ettn: true },
      });
      return updated;
    }

    // IPTAL
    if (inv.status === "IPTAL") throw new ServiceError("CONFLICT", "Fatura zaten iptal edilmiş.");
    if (inv._count.allocations > 0 || toDecimal(inv.paidAmount).gt(0)) {
      throw new ServiceError("CONFLICT", "Tahsilatı/ödemesi bulunan fatura iptal edilemez. Önce ödeme kayıtlarını geri alın.");
    }
    return tx.invoice.update({
      where: { id },
      data: { status: "IPTAL", cancelledAt: new Date() },
      select: { id: true, status: true, invoiceNumber: true, ettn: true },
    });
  }, TX_OPTIONS);
}

/** Yalnızca taslak faturalar silinebilir; onaylı belge iptal edilir. */
export async function deleteInvoice(actor: Actor, id: string) {
  await authorize(actor, "write");
  const inv = await prisma.invoice.findFirst({ where: { id, companyId: actor.companyId }, select: { status: true } });
  if (!inv) throw new ServiceError("NOT_FOUND", "Fatura bulunamadı.");
  if (inv.status !== "TASLAK") throw new ServiceError("CONFLICT", "Yalnızca taslak faturalar silinebilir; onaylı faturayı iptal edin.");
  // Tekliften dönüştürülmüş taslak silinirse teklif yeniden dönüştürülebilir olur (kilit + bağlantı kalkar).
  await prisma.$transaction([
    prisma.proposal.updateMany({ where: { convertedInvoiceId: id, companyId: actor.companyId }, data: { convertedInvoiceId: null, convertedAt: null } }),
    prisma.invoice.delete({ where: { id } }),
  ]);
  return { id, deleted: true };
}

// -----------------------------------------------------------------------------
// Parçalı tahsilat / ödeme
// -----------------------------------------------------------------------------

export async function addInvoicePayment(actor: Actor, id: string, input: unknown) {
  await authorize(actor, "write");
  const p = parseOrThrow(paymentSchema, input);
  const fx = await getTcmbRates(); // ağ çağrısı DB transaction'ı dışında

  return prisma.$transaction(
    (tx) =>
      payInvoiceTx(tx, actor.companyId, id, {
        accountId: p.accountId,
        amount: new Decimal(p.amount),
        accountAmount: p.accountAmount ? new Decimal(p.accountAmount) : null,
        transactionDate: p.transactionDate,
        description: p.description,
        referenceNo: p.referenceNo,
        rates: fx.rates,
      }),
    TX_OPTIONS,
  );
}

/**
 * Verilen DB transaction'ında faturaya tahsilat/ödeme işler (satır kilidi, durum ve kalan kontrolü,
 * hareket + dağıtım + bakiye, paidAmount/durum güncellemesi). Banka ekstresi içe aktarımı da kullanır.
 */
export async function payInvoiceTx(tx: Prisma.TransactionClient, companyId: string, id: string, p: DocumentPaymentParams) {
  await tx.$queryRaw`SELECT 1 FROM "Invoice" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
  const inv = await tx.invoice.findFirst({ where: { id, companyId } });
  if (!inv) throw new ServiceError("NOT_FOUND", "Fatura bulunamadı.");
  if (inv.type === "PROFORMA") throw new ServiceError("VALIDATION", "Proforma faturaya tahsilat/ödeme girilemez.");
  if (!OPEN_STATUSES.includes(inv.status)) {
    throw new ServiceError(
      "CONFLICT",
      inv.status === "TASLAK" ? "Önce faturayı onaylayın." : inv.status === "ODENDI" ? "Fatura zaten tamamen ödenmiş." : "İptal edilmiş faturaya ödeme girilemez.",
    );
  }

  const amount = p.amount;
  const remaining = toDecimal(inv.payableTotal).minus(toDecimal(inv.paidAmount));
  if (amount.gt(remaining)) {
    throw new ServiceError("VALIDATION", `Tutar kalan bakiyeyi (${remaining.toFixed(2)} ${inv.currency}) aşamaz.`, {
      amount: [`En fazla ${remaining.toFixed(2)} ${inv.currency}`],
    });
  }

  const isSale = inv.direction === "SATIS";
  const transaction = await recordPaymentTx(tx, {
    companyId,
    type: isSale ? "TAHSILAT" : "ODEME",
    accountId: p.accountId,
    contactId: inv.contactId,
    documentCurrency: inv.currency,
    amount,
    accountAmount: p.accountAmount,
    transactionDate: p.transactionDate,
    description: p.description ?? `${inv.invoiceNumber ?? "Fatura"} ${isSale ? "tahsilatı" : "ödemesi"}`,
    referenceNo: p.referenceNo,
    allocation: { invoiceId: inv.id },
    rates: p.rates,
    importHash: p.importHash,
  });

  const paid = toDecimal(inv.paidAmount).plus(amount);
  const status: InvoiceStatus = paid.gte(toDecimal(inv.payableTotal)) ? "ODENDI" : "KISMI_ODENDI";
  await tx.invoice.update({ where: { id: inv.id }, data: { paidAmount: paid.toFixed(2), status } });

  return { transaction, invoice: { id: inv.id, status, paidAmount: paid.toFixed(2), remaining: toDecimal(inv.payableTotal).minus(paid).toFixed(2) } };
}
