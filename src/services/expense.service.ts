import { Prisma, type Expense } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, round2, toDecimal, type CurrencyCode } from "@/lib/money";
import { deleteReceipt, readReceipt, saveReceipt, STORAGE_PREFIX } from "@/lib/storage";
import { dateOnlyToDate, todayIstanbul } from "@/lib/validations/common";
import { expenseListQuerySchema, expenseSchema, type ExpenseListQuery } from "@/lib/validations/expense";
import { paymentSchema } from "@/lib/validations/invoice";
import { calculateExpense } from "./tax-engine";
import { authorize, parseOrThrow, type Actor } from "./context";
import { resolveProjectId } from "./project-link";
import { getTcmbRates } from "./exchange-rate.service";
import { recordPaymentTx, reversePaymentTx, TX_OPTIONS, type DocumentPaymentParams } from "./transaction.service";

export type ExpenseCategoryDTO = { id: string; name: string; isKkegDefault: boolean };

export type ExpenseDTO = {
  id: string;
  status: Expense["status"];
  category: { id: string; name: string };
  contact: { id: string; name: string } | null;
  project: { id: string; name: string } | null;
  documentNumber: string | null;
  expenseDate: string;
  dueDate: string | null;
  description: string | null;
  currency: CurrencyCode;
  exchangeRate: string;
  netAmount: string;
  vatRate: number;
  vatAmount: string;
  stopajRate: string;
  stopajAmount: string;
  totalAmount: string;
  payableAmount: string;
  paidAmount: string;
  remaining: string;
  isKkeg: boolean;
  /** Fiş görüntüleme adresi: yüklenen dosya için yetkili API yolu, harici bağlantı için URL. */
  receiptUrl: string | null;
  /** Virman banka masrafından otomatik oluşturuldu mu? */
  fromTransfer: boolean;
  createdAt: string;
};

const fix2 = (v: { toString(): string }) => toDecimal(v).toFixed(2);
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

type ExpenseRow = Expense & {
  category: { id: string; name: string };
  contact: { id: string; name: string } | null;
  project: { id: string; name: string } | null;
  allocations: { transaction: { type: string } }[];
};

const expenseInclude = {
  category: { select: { id: true, name: true } },
  contact: { select: { id: true, name: true } },
  project: { select: { id: true, name: true } },
  allocations: { select: { transaction: { select: { type: true } } } },
} satisfies Prisma.ExpenseInclude;

function toDTO(e: ExpenseRow): ExpenseDTO {
  return {
    id: e.id,
    status: e.status,
    category: e.category,
    contact: e.contact,
    project: e.project,
    documentNumber: e.documentNumber,
    expenseDate: dateOnly(e.expenseDate),
    dueDate: e.dueDate ? dateOnly(e.dueDate) : null,
    description: e.description,
    currency: e.currency,
    exchangeRate: toDecimal(e.exchangeRate).toFixed(),
    netAmount: fix2(e.netAmount),
    vatRate: toDecimal(e.vatRate).toNumber(),
    vatAmount: fix2(e.vatAmount),
    stopajRate: toDecimal(e.stopajRate).toFixed(),
    stopajAmount: fix2(e.stopajAmount),
    totalAmount: fix2(e.totalAmount),
    payableAmount: fix2(e.payableAmount),
    paidAmount: fix2(e.paidAmount),
    remaining: toDecimal(e.payableAmount).minus(toDecimal(e.paidAmount)).toFixed(2),
    isKkeg: e.isKkeg,
    receiptUrl: e.receiptImageUrl
      ? e.receiptImageUrl.startsWith(STORAGE_PREFIX)
        ? `/api/v1/expenses/${e.id}/receipt`
        : e.receiptImageUrl
      : null,
    fromTransfer: e.allocations.some((a) => a.transaction.type === "VIRMAN"),
    createdAt: e.createdAt.toISOString(),
  };
}

// -----------------------------------------------------------------------------
// Sorgular
// -----------------------------------------------------------------------------

export async function listExpenseCategories(actor: Actor): Promise<ExpenseCategoryDTO[]> {
  await authorize(actor, "read");
  return prisma.expenseCategory.findMany({
    where: { companyId: actor.companyId },
    select: { id: true, name: true, isKkegDefault: true },
    orderBy: { name: "asc" },
  });
}

export async function listExpenses(actor: Actor, query: ExpenseListQuery = {}) {
  await authorize(actor, "read");
  const { categoryId, kkeg, status, q, page, pageSize } = expenseListQuerySchema.parse(query);
  const where: Prisma.ExpenseWhereInput = {
    companyId: actor.companyId,
    status: status ?? { not: "IPTAL" },
    ...(categoryId && { categoryId }),
    ...(kkeg && { isKkeg: true }),
    ...(q && {
      OR: [
        { description: { contains: q, mode: "insensitive" } },
        { documentNumber: { contains: q, mode: "insensitive" } },
        { contact: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
  };
  const [total, rows] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({
      where,
      include: expenseInclude,
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { items: rows.map(toDTO), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Bu ayın gider özeti (TL karşılığı): toplam, indirilecek KDV, KKEG, ödenmemiş. */
export async function getExpenseStats(actor: Actor) {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [row] = await prisma.$queryRaw<{ total: string | null; vat: string | null; kkeg: string | null; unpaid: string | null }[]>(Prisma.sql`
    SELECT
      SUM(CASE WHEN "expenseDate" >= ${monthStart}::date THEN ROUND("totalAmount" * "exchangeRate", 2) END)::text AS total,
      SUM(CASE WHEN "expenseDate" >= ${monthStart}::date AND NOT "isKkeg" THEN ROUND("vatAmount" * "exchangeRate", 2) END)::text AS vat,
      SUM(CASE WHEN "expenseDate" >= ${monthStart}::date AND "isKkeg" THEN ROUND("totalAmount" * "exchangeRate", 2) END)::text AS kkeg,
      SUM(ROUND(("payableAmount" - "paidAmount") * "exchangeRate", 2))::text AS unpaid
    FROM "Expense"
    WHERE "companyId" = ${actor.companyId} AND "status" <> 'IPTAL'
  `);
  return {
    monthTotalTry: new Decimal(row?.total ?? 0).toFixed(2),
    // KKEG'e ait KDV indirilemez (KDVK 30/d); bu yüzden indirilecek KDV'den hariç tutulur.
    monthDeductibleVatTry: new Decimal(row?.vat ?? 0).toFixed(2),
    monthKkegTry: new Decimal(row?.kkeg ?? 0).toFixed(2),
    unpaidTry: new Decimal(row?.unpaid ?? 0).toFixed(2),
  };
}

async function findExpense(companyId: string, id: string) {
  const e = await prisma.expense.findFirst({ where: { id, companyId }, include: expenseInclude });
  if (!e) throw new ServiceError("NOT_FOUND", "Gider bulunamadı.");
  return e;
}

export async function getExpense(actor: Actor, id: string): Promise<ExpenseDTO> {
  await authorize(actor, "read");
  return toDTO(await findExpense(actor.companyId, id));
}

// -----------------------------------------------------------------------------
// Oluşturma (opsiyonel peşin ödeme + fiş dosyası)
// -----------------------------------------------------------------------------

export async function createExpense(actor: Actor, input: unknown, receiptFile?: File | null): Promise<ExpenseDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(expenseSchema, input);

  const [category, contact] = await Promise.all([
    prisma.expenseCategory.findFirst({ where: { id: d.categoryId, companyId: actor.companyId } }),
    d.contactId
      ? prisma.contact.findFirst({ where: { id: d.contactId, companyId: actor.companyId, deletedAt: null } })
      : Promise.resolve(null),
  ]);
  if (!category) throw new ServiceError("NOT_FOUND", "Kategori bulunamadı.", { categoryId: ["Kategori bulunamadı"] });
  if (d.contactId && !contact) throw new ServiceError("NOT_FOUND", "Cari bulunamadı.", { contactId: ["Cari bulunamadı"] });
  const projectId = await resolveProjectId(actor.companyId, d.projectId);

  const calc = calculateExpense({ netAmount: d.netAmount, vatRate: d.vatRate, stopajRate: d.stopajRate });
  const fx = d.paidNow ? await getTcmbRates() : null;

  // Dosya DB kaydından önce yazılır; DB işlemi başarısız olursa silinir.
  const receiptKey = receiptFile && receiptFile.size > 0 ? await saveReceipt(actor.companyId, receiptFile) : null;

  try {
    const id = await prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          companyId: actor.companyId,
          categoryId: category.id,
          contactId: contact?.id ?? null,
          projectId,
          status: "ODENMEDI",
          documentNumber: d.documentNumber,
          expenseDate: dateOnlyToDate(d.expenseDate),
          dueDate: d.dueDate ? dateOnlyToDate(d.dueDate) : null,
          description: d.description,
          currency: d.currency,
          exchangeRate: d.exchangeRate,
          netAmount: calc.netAmount.toFixed(2),
          vatRate: String(d.vatRate),
          vatAmount: calc.vatAmount.toFixed(2),
          stopajRate: d.stopajRate,
          stopajAmount: calc.stopajAmount.toFixed(2),
          totalAmount: calc.totalAmount.toFixed(2),
          payableAmount: calc.payableAmount.toFixed(2),
          isKkeg: d.isKkeg ?? category.isKkegDefault,
          receiptImageUrl: receiptKey ?? d.receiptImageUrl,
        },
      });

      if (d.paidNow && calc.payableAmount.gt(0)) {
        const account = await tx.account.findFirst({ where: { id: d.paymentAccountId!, companyId: actor.companyId } });
        if (account && account.currency !== d.currency) {
          throw new ServiceError("VALIDATION", "Peşin ödemede hesabın para birimi giderle aynı olmalıdır.", {
            paymentAccountId: [`${d.currency} cinsinden bir hesap seçin`],
          });
        }
        await recordPaymentTx(tx, {
          companyId: actor.companyId,
          type: "ODEME",
          accountId: d.paymentAccountId!,
          contactId: contact?.id ?? null,
          documentCurrency: d.currency,
          amount: calc.payableAmount,
          accountAmount: null,
          transactionDate: d.expenseDate,
          description: d.description ?? `${category.name} gideri`,
          referenceNo: d.documentNumber,
          allocation: { expenseId: expense.id },
          rates: fx!.rates,
        });
        await tx.expense.update({
          where: { id: expense.id },
          data: { status: "ODENDI", paidAmount: calc.payableAmount.toFixed(2) },
        });
      }
      return expense.id;
    }, TX_OPTIONS);
    return getExpense(actor, id);
  } catch (e) {
    await deleteReceipt(receiptKey);
    // Peşin ödeme hatalarını formdaki ödeme alanına yönlendir.
    if (e instanceof ServiceError && e.fieldErrors?.amount) {
      throw new ServiceError(e.code, e.message, { paymentAccountId: e.fieldErrors.amount });
    }
    throw e;
  }
}

// -----------------------------------------------------------------------------
// Ödeme ekleme
// -----------------------------------------------------------------------------

export async function addExpensePayment(actor: Actor, id: string, input: unknown) {
  await authorize(actor, "write");
  const p = parseOrThrow(paymentSchema, input);
  const fx = await getTcmbRates();

  return prisma.$transaction(
    (tx) =>
      payExpenseTx(tx, actor.companyId, id, {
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

/** Verilen DB transaction'ında gidere ödeme işler (satır kilidi + kalan kontrolü). Banka içe aktarımı da kullanır. */
export async function payExpenseTx(tx: Prisma.TransactionClient, companyId: string, id: string, p: DocumentPaymentParams) {
  await tx.$queryRaw`SELECT 1 FROM "Expense" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
  const e = await tx.expense.findFirst({ where: { id, companyId } });
  if (!e) throw new ServiceError("NOT_FOUND", "Gider bulunamadı.");
  if (e.status === "IPTAL") throw new ServiceError("CONFLICT", "İptal edilmiş gidere ödeme girilemez.");
  if (e.status === "ODENDI") throw new ServiceError("CONFLICT", "Gider zaten tamamen ödenmiş.");

  const amount = p.amount;
  const remaining = toDecimal(e.payableAmount).minus(toDecimal(e.paidAmount));
  if (amount.gt(remaining)) {
    throw new ServiceError("VALIDATION", `Tutar kalan borcu (${remaining.toFixed(2)} ${e.currency}) aşamaz.`, {
      amount: [`En fazla ${remaining.toFixed(2)} ${e.currency}`],
    });
  }

  const transaction = await recordPaymentTx(tx, {
    companyId,
    type: "ODEME",
    accountId: p.accountId,
    contactId: e.contactId,
    documentCurrency: e.currency,
    amount,
    accountAmount: p.accountAmount,
    transactionDate: p.transactionDate,
    description: p.description ?? e.description ?? "Gider ödemesi",
    referenceNo: p.referenceNo,
    allocation: { expenseId: e.id },
    rates: p.rates,
    importHash: p.importHash,
  });
  const paid = toDecimal(e.paidAmount).plus(amount);
  const status = paid.gte(toDecimal(e.payableAmount)) ? "ODENDI" : "KISMI_ODENDI";
  await tx.expense.update({ where: { id: e.id }, data: { paidAmount: paid.toFixed(2), status } });
  return { transaction, expense: { id: e.id, status, paidAmount: paid.toFixed(2), remaining: round2(toDecimal(e.payableAmount).minus(paid)).toFixed(2) } };
}

// -----------------------------------------------------------------------------
// Silme: bağlı ödemeler geri alınır (hesap bakiyeleri düzeltilir)
// -----------------------------------------------------------------------------

export async function deleteExpense(actor: Actor, id: string) {
  await authorize(actor, "write");
  const receiptKey = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Expense" WHERE "id" = ${id} AND "companyId" = ${actor.companyId} FOR UPDATE`;
    const e = await tx.expense.findFirst({
      where: { id, companyId: actor.companyId },
      include: {
        allocations: { include: { transaction: { select: { id: true, type: true, _count: { select: { allocations: true } } } } } },
      },
    });
    if (!e) throw new ServiceError("NOT_FOUND", "Gider bulunamadı.");
    if (e.allocations.some((a) => a.transaction.type === "VIRMAN")) {
      throw new ServiceError("CONFLICT", "Bu gider bir virmanın banka masrafıdır; virmanla birlikte yönetilir.");
    }
    if (e.allocations.some((a) => a.transaction._count.allocations > 1)) {
      throw new ServiceError("CONFLICT", "Bu giderin ödemesi başka belgeleri de kapatıyor; önce ödemeyi düzenleyin.");
    }
    for (const a of e.allocations) await reversePaymentTx(tx, a.transaction.id);
    await tx.expense.delete({ where: { id } });
    return e.receiptImageUrl;
  }, TX_OPTIONS);
  await deleteReceipt(receiptKey);
  return { id, deleted: true };
}

/** Yüklenen fiş dosyasını yetki kontrolüyle döndürür. */
export async function getExpenseReceipt(actor: Actor, id: string) {
  await authorize(actor, "read");
  const e = await prisma.expense.findFirst({ where: { id, companyId: actor.companyId }, select: { receiptImageUrl: true } });
  if (!e?.receiptImageUrl?.startsWith(STORAGE_PREFIX)) throw new ServiceError("NOT_FOUND", "Fiş dosyası bulunamadı.");
  return readReceipt(e.receiptImageUrl);
}
