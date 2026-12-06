import "server-only";
/**
 * V2.1-B2 · Banka ekstresi içe aktarma ve eşleştirme.
 *
 * İki adım, durumsuz:
 *  1. `previewStatement` — dosyayı (.xlsx / .csv) okur, sütunları tanır (veya kullanıcının eşlemesini
 *     uygular), her satıra parmak izi hash'i üretir, daha önce içe aktarılmışları işaretler ve açık
 *     fatura / gider / kategori eşleştirme önerileri sunar. Veritabanına yazmaz.
 *  2. `commitStatement` — kullanıcının onayladığı satırları işler. Hash'ler sunucuda yeniden hesaplanır
 *     (istemciye güvenilmez); her satır kendi DB transaction'ında işlenir, `(accountId, importHash)`
 *     benzersiz kısıtı aynı satırın iki kez kaydedilmesini veritabanı düzeyinde engeller.
 *
 * Satır aksiyonları: INVOICE (açık satış/alış faturasına tahsilat/ödeme), EXPENSE (ödenmemiş gidere
 * ödeme), NEW_EXPENSE (seçilen kategoride peşin ödenmiş gider), SKIP.
 */
import ExcelJS from "exceljs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, round2, toDecimal, type CurrencyCode } from "@/lib/money";
import { dateOnlySchema, dateOnlyToDate } from "@/lib/validations/common";
import {

  decodeText,
  importHashes,
  parseCsv,
  parseStatementGrid,
  suggestCategory,
  suggestDocuments,
  type Cell,
  type ColumnMapping,
  type MatchSuggestion,
  type OpenDocument,
  type SkippedLine,
  type StatementRow,
} from "@/lib/bank/statement-parser";
import { authorize, parseOrThrow, type Actor } from "./context";
import { getTcmbRates } from "./exchange-rate.service";
import { payInvoiceTx } from "./invoice.service";
import { payExpenseTx } from "./expense.service";
import { recordPaymentTx } from "./transaction.service";

export const MAX_STATEMENT_BYTES = 5 * 1024 * 1024;
const IMPORT_TX = { maxWait: 10_000, timeout: 15_000 } as const;

// -----------------------------------------------------------------------------
// Dosya okuma
// -----------------------------------------------------------------------------

function excelCell(v: ExcelJS.CellValue): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || v instanceof Date) return v;
  if (typeof v === "boolean") return String(v);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return excelCell(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text);
    if ("error" in v) return null;
  }
  return String(v);
}

async function readXlsx(buf: Buffer): Promise<Cell[][]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new ServiceError("VALIDATION", "Excel dosyası okunamadı. Dosyayı .xlsx veya .csv olarak yeniden kaydedin.", { file: ["Dosya okunamadı"] });
  }
  // En çok satırı olan sayfa (bazı bankalar ilk sayfaya kapak/özet koyar)
  const ws = [...wb.worksheets].sort((a, b) => b.actualRowCount - a.actualRowCount)[0];
  if (!ws) return [];
  const grid: Cell[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const cells: Cell[] = [];
    for (let c = 1; c <= Math.min(row.cellCount, 40); c++) cells.push(excelCell(row.getCell(c).value));
    grid[n - 1] = cells;
  });
  for (let i = 0; i < grid.length; i++) grid[i] ??= [];
  return grid;
}

/** İçerik imzasına göre: PK (xlsx zip) · D0CF11E0 (eski .xls, desteklenmez) · diğer → CSV metni. */
export async function readStatementFile(file: File): Promise<{ grid: Cell[][]; format: "XLSX" | "CSV" }> {
  if (!file || file.size === 0) throw new ServiceError("VALIDATION", "Ekstre dosyası seçin.", { file: ["Dosya seçin"] });
  if (file.size > MAX_STATEMENT_BYTES) throw new ServiceError("VALIDATION", "Dosya en fazla 5 MB olabilir.", { file: ["Dosya çok büyük"] });
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf[0] === 0x50 && buf[1] === 0x4b) return { grid: await readXlsx(buf), format: "XLSX" };
  if (buf.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    throw new ServiceError("VALIDATION", "Eski Excel (.xls) biçimi desteklenmiyor. Ekstreyi .xlsx veya .csv olarak kaydedip yükleyin.", {
      file: ["Eski .xls biçimi"],
    });
  }
  if (buf.subarray(0, 5).toString() === "%PDF-") {
    throw new ServiceError("VALIDATION", "PDF ekstre okunamaz; internet şubesinden Excel (.xlsx) veya CSV olarak indirin.", { file: ["PDF desteklenmez"] });
  }
  const text = decodeText(buf);
  if (/\u0000/.test(text.slice(0, 2000))) throw new ServiceError("VALIDATION", "Dosya CSV veya Excel değil.", { file: ["Desteklenmeyen dosya"] });
  return { grid: parseCsv(text), format: "CSV" };
}

// -----------------------------------------------------------------------------
// Önizleme
// -----------------------------------------------------------------------------

const mappingSchema = z
  .object({
    headerRow: z.coerce.number().int().min(0).max(200),
    date: z.coerce.number().int().min(0).max(39).optional(),
    description: z.coerce.number().int().min(0).max(39).optional(),
    amount: z.coerce.number().int().min(0).max(39).optional(),
    debit: z.coerce.number().int().min(0).max(39).optional(),
    credit: z.coerce.number().int().min(0).max(39).optional(),
    balance: z.coerce.number().int().min(0).max(39).optional(),
    reference: z.coerce.number().int().min(0).max(39).optional(),
    invert: z.boolean().optional(),
  })
  .refine((m) => m.date !== undefined && m.description !== undefined, "Tarih ve açıklama sütunlarını seçin")
  .refine((m) => m.amount !== undefined || m.debit !== undefined || m.credit !== undefined, "Tutar veya borç/alacak sütununu seçin");

export type PreviewRow = StatementRow & {
  hash: string;
  status: "NEW" | "DUPLICATE";
  /** Hesapta aynı gün ve tutarda elle girilmiş bir hareket var (olası çift kayıt) */
  similarExisting: boolean;
  suggestions: MatchSuggestion[];
  suggestedCategory: { id: string; name: string } | null;
};

export type StatementPreview = {
  account: { id: string; name: string; currency: CurrencyCode; bankName: string | null };
  format: "XLSX" | "CSV";
  bank: string | null;
  headerRow: number | null;
  headers: string[];
  /** Başlık satırı bulunamazsa eşleme için ilk satırlar */
  sampleRows: string[][];
  mapping: ColumnMapping;
  rows: PreviewRow[];
  skipped: SkippedLine[];
  counts: { total: number; new: number; duplicate: number; incoming: string; outgoing: string };
};

async function importableAccount(actor: Actor, accountId: string) {
  const account = await prisma.account.findFirst({ where: { id: accountId, companyId: actor.companyId } });
  if (!account) throw new ServiceError("NOT_FOUND", "Hesap bulunamadı.");
  if (account.type === "KASA") throw new ServiceError("VALIDATION", "Ekstre içe aktarma yalnızca banka, kredi kartı ve POS hesaplarında kullanılabilir.");
  if (!account.isActive) throw new ServiceError("VALIDATION", "Pasif hesaba içe aktarma yapılamaz.");
  return account;
}

async function openDocuments(companyId: string, currency: CurrencyCode): Promise<OpenDocument[]> {
  const [invoices, expenses] = await Promise.all([
    prisma.invoice.findMany({
      where: { companyId, currency, status: { in: ["ONAYLANDI", "KISMI_ODENDI"] }, type: { not: "PROFORMA" } },
      select: { id: true, direction: true, invoiceNumber: true, payableTotal: true, paidAmount: true, issueDate: true, contact: { select: { name: true } } },
      orderBy: { issueDate: "asc" },
      take: 500,
    }),
    prisma.expense.findMany({
      where: { companyId, currency, status: { in: ["ODENMEDI", "KISMI_ODENDI"] } },
      select: { id: true, description: true, payableAmount: true, paidAmount: true, expenseDate: true, documentNumber: true, contact: { select: { name: true } } },
      orderBy: { expenseDate: "asc" },
      take: 500,
    }),
  ]);
  return [
    ...invoices.map((i) => ({
      id: i.id,
      kind: "INVOICE" as const,
      direction: i.direction === "SATIS" ? ("IN" as const) : ("OUT" as const),
      number: i.invoiceNumber,
      contactName: i.contact.name,
      remaining: toDecimal(i.payableTotal).minus(toDecimal(i.paidAmount)).toFixed(2),
      date: i.issueDate.toISOString().slice(0, 10),
    })),
    ...expenses.map((e) => ({
      id: e.id,
      kind: "EXPENSE" as const,
      direction: "OUT" as const,
      number: e.documentNumber,
      contactName: e.contact?.name ?? null,
      description: e.description,
      remaining: toDecimal(e.payableAmount).minus(toDecimal(e.paidAmount)).toFixed(2),
      date: e.expenseDate.toISOString().slice(0, 10),
    })),
  ];
}

export async function previewStatement(actor: Actor, accountId: string, file: File, mappingInput?: unknown): Promise<StatementPreview> {
  await authorize(actor, "write");
  const account = await importableAccount(actor, accountId);
  const { grid, format } = await readStatementFile(file);

  let override: { headerRow: number; mapping: ColumnMapping } | undefined;
  if (mappingInput !== undefined && mappingInput !== null && mappingInput !== "") {
    const raw = typeof mappingInput === "string" ? JSON.parse(mappingInput) : mappingInput;
    const { headerRow, ...mapping } = parseOrThrow(mappingSchema, raw);
    override = { headerRow, mapping };
  }
  const parsed = parseStatementGrid(grid, override);
  const hashes = importHashes(account.id, parsed.rows);

  const [existing, similar, docs, categories] = await Promise.all([
    hashes.length
      ? prisma.transaction.findMany({ where: { accountId: account.id, importHash: { in: hashes } }, select: { importHash: true } })
      : Promise.resolve([]),
    parsed.rows.length
      ? prisma.transaction.findMany({
          where: {
            accountId: account.id,
            importHash: null,
            transactionDate: { in: [...new Set(parsed.rows.map((r) => r.date))].map(dateOnlyToDate) },
          },
          select: { transactionDate: true, amount: true, type: true },
        })
      : Promise.resolve([]),
    openDocuments(actor.companyId, account.currency),
    prisma.expenseCategory.findMany({ where: { companyId: actor.companyId }, select: { id: true, name: true, isKkegDefault: true }, orderBy: { name: "asc" } }),
  ]);
  const known = new Set(existing.map((e) => e.importHash));
  const similarKeys = new Set(
    similar.map((t) => `${t.transactionDate.toISOString().slice(0, 10)}|${(t.type === "TAHSILAT" ? toDecimal(t.amount) : toDecimal(t.amount).neg()).toFixed(2)}`),
  );

  let incoming = new Decimal(0);
  let outgoing = new Decimal(0);
  const rows: PreviewRow[] = parsed.rows.map((r, i) => {
    const amt = new Decimal(r.amount);
    if (amt.gt(0)) incoming = incoming.plus(amt);
    else outgoing = outgoing.plus(amt.abs());
    const cat = amt.lt(0) ? suggestCategory(r.description, categories) : null;
    return {
      ...r,
      hash: hashes[i],
      status: known.has(hashes[i]) ? "DUPLICATE" : "NEW",
      similarExisting: similarKeys.has(`${r.date}|${amt.toFixed(2)}`),
      suggestions: suggestDocuments(r, docs),
      suggestedCategory: cat ? { id: cat.id, name: cat.name } : null,
    };
  });

  const dup = rows.filter((r) => r.status === "DUPLICATE").length;
  return {
    account: { id: account.id, name: account.name, currency: account.currency, bankName: account.bankName },
    format,
    bank: parsed.bank,
    headerRow: parsed.headerRow,
    headers: parsed.headers,
    sampleRows: grid.slice(0, 12).map((r) => (r ?? []).map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c === null || c === undefined ? "" : String(c)))),
    mapping: parsed.mapping,
    rows,
    skipped: parsed.skipped,
    counts: { total: rows.length, new: rows.length - dup, duplicate: dup, incoming: incoming.toFixed(2), outgoing: outgoing.toFixed(2) },
  };
}

// -----------------------------------------------------------------------------
// Onay / içe aktarma
// -----------------------------------------------------------------------------

const commitRowSchema = z.object({
  line: z.coerce.number().int().min(1),
  date: dateOnlySchema,
  description: z.string().max(500),
  amount: z.string().regex(/^-?\d{1,13}(\.\d{1,2})?$/, "Geçersiz tutar"),
  reference: z.string().max(100).nullable().optional().transform((v) => v || null),
  action: z.enum(["SKIP", "INVOICE", "EXPENSE", "NEW_EXPENSE"]).default("SKIP"),
  targetId: z.string().max(40).nullable().optional(),
  categoryId: z.string().max(40).nullable().optional(),
  vatRate: z.coerce.number().refine((v) => [0, 1, 10, 20].includes(v), "KDV oranı %0, %1, %10 veya %20").optional(),
});

/** İstemci önizlemedeki TÜM satırları dosya sırasıyla gönderir (tekrar sırası hash'e girer). */
export const commitStatementSchema = z.object({
  rows: z.array(commitRowSchema).min(1, "İçe aktarılacak satır yok").max(1000),
});

export type CommitRowResult = { line: number; status: "IMPORTED" | "DUPLICATE" | "SKIPPED" | "ERROR"; message?: string; transactionId?: string };
export type CommitResult = { imported: number; duplicates: number; skipped: number; errors: number; results: CommitRowResult[] };

export async function commitStatement(actor: Actor, accountId: string, input: unknown): Promise<CommitResult> {
  await authorize(actor, "write");
  const account = await importableAccount(actor, accountId);
  const { rows } = parseOrThrow(commitStatementSchema, input);
  const hashes = importHashes(account.id, rows);
  const fx = await getTcmbRates();

  const existing = new Set(
    (await prisma.transaction.findMany({ where: { accountId: account.id, importHash: { in: hashes } }, select: { importHash: true } })).map(
      (t) => t.importHash,
    ),
  );

  const results: CommitRowResult[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const hash = hashes[i];
    if (r.action === "SKIP") {
      results.push({ line: r.line, status: "SKIPPED" });
      continue;
    }
    if (existing.has(hash)) {
      results.push({ line: r.line, status: "DUPLICATE", message: "Zaten içe aktarılmış" });
      continue;
    }
    const amount = new Decimal(r.amount);
    const abs = amount.abs();
    const incoming = amount.gt(0);
    const common = {
      accountId: account.id,
      amount: abs,
      accountAmount: null,
      transactionDate: r.date,
      description: r.description.slice(0, 500),
      referenceNo: r.reference,
      rates: fx.rates,
      importHash: hash,
    };
    try {
      const txId = await prisma.$transaction(async (tx) => {
        if (r.action === "INVOICE") {
          if (!r.targetId) throw new ServiceError("VALIDATION", "Fatura seçin.");
          const inv = await tx.invoice.findFirst({ where: { id: r.targetId, companyId: actor.companyId }, select: { direction: true } });
          if (!inv) throw new ServiceError("NOT_FOUND", "Fatura bulunamadı.");
          if ((inv.direction === "SATIS") !== incoming) {
            throw new ServiceError("VALIDATION", incoming ? "Giriş hareketi yalnızca satış faturasına bağlanabilir." : "Çıkış hareketi yalnızca alış faturasına bağlanabilir.");
          }
          return (await payInvoiceTx(tx, actor.companyId, r.targetId, common)).transaction.id;
        }
        if (incoming) throw new ServiceError("VALIDATION", "Giriş hareketi gidere bağlanamaz.");
        if (r.action === "EXPENSE") {
          if (!r.targetId) throw new ServiceError("VALIDATION", "Gider seçin.");
          return (await payExpenseTx(tx, actor.companyId, r.targetId, common)).transaction.id;
        }
        // NEW_EXPENSE: ekstre tutarı KDV dahil toplamdır; net = toplam / (1 + oran), KDV = toplam − net (kuruş farkı olmaz).
        if (!r.categoryId) throw new ServiceError("VALIDATION", "Gider kategorisi seçin.");
        const category = await tx.expenseCategory.findFirst({ where: { id: r.categoryId, companyId: actor.companyId } });
        if (!category) throw new ServiceError("NOT_FOUND", "Kategori bulunamadı.");
        const rate = r.vatRate ?? 0;
        const net = round2(abs.div(new Decimal(1).plus(new Decimal(rate).div(100))));
        const expense = await tx.expense.create({
          data: {
            companyId: actor.companyId,
            categoryId: category.id,
            status: "ODENDI",
            documentNumber: r.reference?.slice(0, 50) ?? null,
            expenseDate: dateOnlyToDate(r.date),
            description: r.description.slice(0, 500),
            currency: account.currency,
            exchangeRate: account.currency === "TRY" ? "1" : fx.rates[account.currency].buying,
            netAmount: net.toFixed(2),
            vatRate: String(rate),
            vatAmount: abs.minus(net).toFixed(2),
            totalAmount: abs.toFixed(2),
            payableAmount: abs.toFixed(2),
            paidAmount: abs.toFixed(2),
            isKkeg: category.isKkegDefault,
          },
        });
        const t = await recordPaymentTx(tx, {
          companyId: actor.companyId,
          type: "ODEME",
          contactId: null,
          documentCurrency: account.currency,
          allocation: { expenseId: expense.id },
          ...common,
        });
        return t.id;
      }, IMPORT_TX);
      existing.add(hash);
      results.push({ line: r.line, status: "IMPORTED", transactionId: txId });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        results.push({ line: r.line, status: "DUPLICATE", message: "Zaten içe aktarılmış" });
      } else if (e instanceof ServiceError) {
        results.push({ line: r.line, status: "ERROR", message: e.message });
      } else {
        console.error("[bank-import] satır işlenemedi", e);
        results.push({ line: r.line, status: "ERROR", message: "Beklenmeyen hata" });
      }
    }
  }

  const count = (s: CommitRowResult["status"]) => results.filter((x) => x.status === s).length;
  return { imported: count("IMPORTED"), duplicates: count("DUPLICATE"), skipped: count("SKIPPED"), errors: count("ERROR"), results };
}


