import { Prisma, type Contact } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, round2, toDecimal, type CurrencyCode } from "@/lib/money";
import { contactListQuerySchema, contactSchema, type ContactListQuery } from "@/lib/validations/contact";
import { dateOnlySchema } from "@/lib/validations/common";
import { authorize, parseOrThrow, type Actor } from "./context";

/*
 * BAKİYE KURALI (şirket gözünden, TL karşılığı):
 *   + Borç   (cari bize borçlanır): onaylı SATIŞ faturası, cariye yapılan ÖDEME
 *   − Alacak (biz cariye borçlanırız): onaylı ALIŞ faturası, cariye bağlı gider, cariden TAHSİLAT
 *   bakiye > 0 → cari borçlu (tahsil edilecek) · bakiye < 0 → cari alacaklı (ödenecek)
 *
 * Taslak, iptal ve proforma faturalar bakiyeyi etkilemez. Dövizli belgeler kendi
 * kurlarıyla TL'ye çevrilir. Tutar olarak tevkifat/stopaj düşülmüş "ödenecek" tutar kullanılır.
 */

// -----------------------------------------------------------------------------
// DTO'lar — Decimal/Date içermez; istemciye ve JSON'a güvenle aktarılır.
// -----------------------------------------------------------------------------

export type ContactDTO = {
  id: string;
  type: Contact["type"];
  name: string;
  taxIdType: Contact["taxIdType"];
  taxNumber: string | null;
  taxOffice: string | null;
  isEInvoiceUser: boolean;
  email: string | null;
  phone: string | null;
  address: string | null;
  district: string | null;
  city: string | null;
  country: string;
  postalCode: string | null;
  notes: string | null;
  currency: CurrencyCode;
  createdAt: string;
};

export type ContactWithBalance = ContactDTO & { balance: string };

function toDTO(c: Contact): ContactDTO {
  return {
    id: c.id,
    type: c.type,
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
    postalCode: c.postalCode,
    notes: c.notes,
    currency: c.currency,
    createdAt: c.createdAt.toISOString(),
  };
}

// -----------------------------------------------------------------------------
// Bakiye
// -----------------------------------------------------------------------------

async function getBalances(companyId: string, contactIds: string[]): Promise<Map<string, string>> {
  if (contactIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<{ contactId: string; balance: string }[]>(Prisma.sql`
    SELECT "contactId", SUM(amt)::text AS balance FROM (
      SELECT "contactId",
             (CASE WHEN "direction" = 'SATIS' THEN 1 ELSE -1 END) * ROUND("payableTotal" * "exchangeRate", 2) AS amt
        FROM "Invoice"
       WHERE "companyId" = ${companyId} AND "contactId" = ANY(${contactIds})
         AND "status" NOT IN ('TASLAK', 'IPTAL') AND "type" <> 'PROFORMA'
      UNION ALL
      SELECT "contactId", -ROUND("payableAmount" * "exchangeRate", 2)
        FROM "Expense"
       WHERE "companyId" = ${companyId} AND "contactId" = ANY(${contactIds}) AND "status" <> 'IPTAL'
      UNION ALL
      SELECT "contactId",
             (CASE WHEN "type" = 'TAHSILAT' THEN -1 ELSE 1 END) * ROUND("amount" * "exchangeRate", 2)
        FROM "Transaction"
       WHERE "companyId" = ${companyId} AND "contactId" = ANY(${contactIds}) AND "type" IN ('TAHSILAT', 'ODEME')
    ) t
    GROUP BY "contactId"
  `);
  return new Map(rows.map((r) => [r.contactId, new Decimal(r.balance).toFixed(2)]));
}

// -----------------------------------------------------------------------------
// Sorgular
// -----------------------------------------------------------------------------

export async function listContacts(actor: Actor, query: ContactListQuery = {}) {
  await authorize(actor, "read");
  const { type, q, page, pageSize } = contactListQuerySchema.parse(query);

  const where: Prisma.ContactWhereInput = {
    companyId: actor.companyId,
    deletedAt: null,
    // "Müşteriler" filtresi "Her İkisi"ni de kapsar; tedarikçi için aynı.
    ...(type && { type: { in: [type, "HER_IKISI"] } }),
    ...(q && {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { taxNumber: { startsWith: q.replace(/\s/g, "") } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
      ],
    }),
  };

  const [total, contacts] = await Promise.all([
    prisma.contact.count({ where }),
    prisma.contact.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  const balances = await getBalances(
    actor.companyId,
    contacts.map((c) => c.id),
  );

  return {
    items: contacts.map((c): ContactWithBalance => ({ ...toDTO(c), balance: balances.get(c.id) ?? "0.00" })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export type ContactOption = {
  id: string;
  name: string;
  type: Contact["type"];
  taxIdType: Contact["taxIdType"];
  taxNumber: string | null;
  isEInvoiceUser: boolean;
  currency: CurrencyCode;
};

/** Fatura/gider formlarındaki cari seçici için hafif liste (yöne göre filtrelenir). */
export async function listContactOptions(actor: Actor, kind?: "MUSTERI" | "TEDARIKCI"): Promise<ContactOption[]> {
  await authorize(actor, "read");
  return prisma.contact.findMany({
    where: { companyId: actor.companyId, deletedAt: null, ...(kind && { type: { in: [kind, "HER_IKISI"] } }) },
    select: { id: true, name: true, type: true, taxIdType: true, taxNumber: true, isEInvoiceUser: true, currency: true },
    orderBy: { name: "asc" },
  });
}

async function findOwnedContact(companyId: string, id: string) {
  const contact = await prisma.contact.findFirst({ where: { id, companyId, deletedAt: null } });
  if (!contact) throw new ServiceError("NOT_FOUND", "Cari kart bulunamadı.");
  return contact;
}

export async function getContact(actor: Actor, id: string): Promise<ContactWithBalance> {
  await authorize(actor, "read");
  const contact = await findOwnedContact(actor.companyId, id);
  const balances = await getBalances(actor.companyId, [id]);
  return { ...toDTO(contact), balance: balances.get(id) ?? "0.00" };
}

// -----------------------------------------------------------------------------
// Yazma işlemleri
// -----------------------------------------------------------------------------

function conflictOnTaxNumber(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    throw new ServiceError("CONFLICT", "Bu VKN/TCKN ile kayıtlı bir cari kart zaten var.", {
      taxNumber: ["Bu VKN/TCKN başka bir caride kayıtlı"],
    });
  }
  throw e;
}

export async function createContact(actor: Actor, input: unknown): Promise<ContactDTO> {
  await authorize(actor, "write");
  const data = parseOrThrow(contactSchema, input);

  try {
    // Aynı VKN/TCKN ile daha önce silinmiş bir cari varsa onu güncel bilgilerle geri getir
    // (companyId + taxNumber benzersiz olduğundan yeni kayıt açılamaz).
    if (data.taxNumber) {
      const deleted = await prisma.contact.findFirst({
        where: { companyId: actor.companyId, taxNumber: data.taxNumber, deletedAt: { not: null } },
        select: { id: true },
      });
      if (deleted) {
        return toDTO(await prisma.contact.update({ where: { id: deleted.id }, data: { ...data, deletedAt: null } }));
      }
    }
    return toDTO(await prisma.contact.create({ data: { ...data, companyId: actor.companyId } }));
  } catch (e) {
    conflictOnTaxNumber(e);
  }
}

/** Kısmi güncelleme: gelen alanlar mevcut kayıtla birleştirilip tüm şema tekrar doğrulanır. */
export async function updateContact(actor: Actor, id: string, input: unknown): Promise<ContactDTO> {
  await authorize(actor, "write");
  const existing = await findOwnedContact(actor.companyId, id);
  const patch = typeof input === "object" && input !== null ? input : {};
  const data = parseOrThrow(contactSchema, { ...toDTO(existing), ...patch });

  try {
    return toDTO(await prisma.contact.update({ where: { id }, data }));
  } catch (e) {
    conflictOnTaxNumber(e);
  }
}

/** Yumuşak silme. Faturası, gideri veya finansal hareketi olan cari silinemez. */
export async function deleteContact(actor: Actor, id: string) {
  await authorize(actor, "write");
  await findOwnedContact(actor.companyId, id);

  const [invoices, expenses, transactions] = await Promise.all([
    prisma.invoice.count({ where: { contactId: id } }),
    prisma.expense.count({ where: { contactId: id } }),
    prisma.transaction.count({ where: { contactId: id } }),
  ]);
  if (invoices + expenses + transactions > 0) {
    const parts = [
      invoices && `${invoices} fatura`,
      expenses && `${expenses} gider`,
      transactions && `${transactions} tahsilat/ödeme`,
    ].filter(Boolean);
    throw new ServiceError(
      "CONFLICT",
      `Bu cariye bağlı ${parts.join(", ")} kaydı var; hareketi olan cari kart silinemez.`,
    );
  }

  await prisma.contact.update({ where: { id }, data: { deletedAt: new Date() } });
  return { id, deleted: true };
}

// -----------------------------------------------------------------------------
// Hesap ekstresi
// -----------------------------------------------------------------------------

export type StatementRowKind = "SATIS_FATURASI" | "ALIS_FATURASI" | "GIDER" | "TAHSILAT" | "ODEME";

export type StatementRow = {
  id: string;
  kind: StatementRowKind;
  date: string; // YYYY-MM-DD
  documentNo: string | null;
  description: string | null;
  currency: CurrencyCode;
  originalAmount: string; // belge para biriminde
  exchangeRate: string;
  debit: string; // TL — borç
  credit: string; // TL — alacak
  balance: string; // TL — yürüyen bakiye
};

export type Statement = {
  contact: ContactWithBalance;
  from: string | null;
  to: string | null;
  openingBalance: string;
  rows: StatementRow[];
  totals: { debit: string; credit: string; closingBalance: string };
};

const toDateOnly = (d: Date) => d.toISOString().slice(0, 10);

export async function getContactStatement(
  actor: Actor,
  id: string,
  range: { from?: string | null; to?: string | null } = {},
): Promise<Statement> {
  const contact = await getContact(actor, id);
  const from = range.from && dateOnlySchema.safeParse(range.from).success ? range.from : null;
  const to = range.to && dateOnlySchema.safeParse(range.to).success ? range.to : null;

  const [invoices, expenses, transactions] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        companyId: actor.companyId,
        contactId: id,
        status: { notIn: ["TASLAK", "IPTAL"] },
        type: { not: "PROFORMA" },
      },
      select: {
        id: true, direction: true, type: true, invoiceNumber: true, issueDate: true, notes: true,
        currency: true, exchangeRate: true, payableTotal: true, createdAt: true,
      },
    }),
    prisma.expense.findMany({
      where: { companyId: actor.companyId, contactId: id, status: { not: "IPTAL" } },
      select: {
        id: true, documentNumber: true, expenseDate: true, description: true, currency: true,
        exchangeRate: true, payableAmount: true, createdAt: true, category: { select: { name: true } },
      },
    }),
    prisma.transaction.findMany({
      where: { companyId: actor.companyId, contactId: id, type: { in: ["TAHSILAT", "ODEME"] } },
      select: {
        id: true, type: true, transactionDate: true, description: true, referenceNo: true, currency: true,
        exchangeRate: true, amount: true, createdAt: true, account: { select: { name: true } },
      },
    }),
  ]);

  type Raw = Omit<StatementRow, "debit" | "credit" | "balance"> & { signed: Decimal; createdAt: Date };
  const raw: Raw[] = [];
  const tl = (amount: { toString(): string }, rate: { toString(): string }) => round2(toDecimal(amount).mul(toDecimal(rate)));

  for (const inv of invoices) {
    const v = tl(inv.payableTotal, inv.exchangeRate);
    const sales = inv.direction === "SATIS";
    raw.push({
      id: inv.id,
      kind: sales ? "SATIS_FATURASI" : "ALIS_FATURASI",
      date: toDateOnly(inv.issueDate),
      documentNo: inv.invoiceNumber,
      description: inv.notes,
      currency: inv.currency,
      originalAmount: toDecimal(inv.payableTotal).toFixed(2),
      exchangeRate: toDecimal(inv.exchangeRate).toFixed(),
      signed: sales ? v : v.neg(),
      createdAt: inv.createdAt,
    });
  }
  for (const ex of expenses) {
    raw.push({
      id: ex.id,
      kind: "GIDER",
      date: toDateOnly(ex.expenseDate),
      documentNo: ex.documentNumber,
      description: ex.description ?? ex.category.name,
      currency: ex.currency,
      originalAmount: toDecimal(ex.payableAmount).toFixed(2),
      exchangeRate: toDecimal(ex.exchangeRate).toFixed(),
      signed: tl(ex.payableAmount, ex.exchangeRate).neg(),
      createdAt: ex.createdAt,
    });
  }
  for (const tx of transactions) {
    const v = tl(tx.amount, tx.exchangeRate);
    raw.push({
      id: tx.id,
      kind: tx.type === "TAHSILAT" ? "TAHSILAT" : "ODEME",
      date: toDateOnly(tx.transactionDate),
      documentNo: tx.referenceNo,
      description: tx.description ?? tx.account.name,
      currency: tx.currency,
      originalAmount: toDecimal(tx.amount).toFixed(2),
      exchangeRate: toDecimal(tx.exchangeRate).toFixed(),
      signed: tx.type === "TAHSILAT" ? v.neg() : v,
      createdAt: tx.createdAt,
    });
  }

  raw.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.getTime() - b.createdAt.getTime());

  // Başlangıç tarihinden önceki hareketler "devreden bakiye" olur.
  let running = new Decimal(0);
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);
  let opening = new Decimal(0);
  const rows: StatementRow[] = [];

  for (const r of raw) {
    if (from && r.date < from) {
      opening = opening.plus(r.signed);
      running = running.plus(r.signed);
      continue;
    }
    if (to && r.date > to) continue;
    running = running.plus(r.signed);
    const debit = r.signed.isPos() ? r.signed : new Decimal(0);
    const credit = r.signed.isNeg() ? r.signed.neg() : new Decimal(0);
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { signed, createdAt, ...rest } = r;
    rows.push({ ...rest, debit: debit.toFixed(2), credit: credit.toFixed(2), balance: running.toFixed(2) });
  }

  return {
    contact,
    from,
    to,
    openingBalance: opening.toFixed(2),
    rows,
    totals: { debit: totalDebit.toFixed(2), credit: totalCredit.toFixed(2), closingBalance: running.toFixed(2) },
  };
}
