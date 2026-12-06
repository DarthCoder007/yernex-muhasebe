import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, round2, toDecimal, type CurrencyCode } from "@/lib/money";
import { convertWithPairRate, fxPair } from "@/lib/fx";
import { transactionListQuerySchema, transferSchema } from "@/lib/validations/account";
import { dateOnlyToDate } from "@/lib/validations/common";
import { getTcmbRates, type FxRates } from "./exchange-rate.service";
import { authorize, parseOrThrow, type Actor } from "./context";

export type TransactionDTO = {
  id: string;
  type: "TAHSILAT" | "ODEME" | "VIRMAN";
  transactionDate: string;
  account: { id: string; name: string; currency: CurrencyCode };
  targetAccount: { id: string; name: string; currency: CurrencyCode } | null;
  contact: { id: string; name: string } | null;
  amount: string;
  currency: CurrencyCode;
  /** İşlem para biriminin TL kuru (TRY için 1). */
  exchangeRate: string;
  targetAmount: string | null;
  fee: string;
  description: string | null;
  referenceNo: string | null;
  createdAt: string;
};

const txInclude = {
  account: { select: { id: true, name: true, currency: true } },
  targetAccount: { select: { id: true, name: true, currency: true } },
  contact: { select: { id: true, name: true } },
} satisfies Prisma.TransactionInclude;

type TxWithRelations = Prisma.TransactionGetPayload<{ include: typeof txInclude }>;

function toDTO(t: TxWithRelations): TransactionDTO {
  return {
    id: t.id,
    type: t.type,
    transactionDate: t.transactionDate.toISOString().slice(0, 10),
    account: t.account,
    targetAccount: t.targetAccount,
    contact: t.contact,
    amount: toDecimal(t.amount).toFixed(2),
    currency: t.currency,
    exchangeRate: toDecimal(t.exchangeRate).toFixed(),
    targetAmount: t.targetAmount ? toDecimal(t.targetAmount).toFixed(2) : null,
    fee: toDecimal(t.fee).toFixed(2),
    description: t.description,
    referenceNo: t.referenceNo,
    createdAt: t.createdAt.toISOString(),
  };
}

export async function listTransactions(actor: Actor, query: unknown = {}): Promise<TransactionDTO[]> {
  await authorize(actor, "read");
  const { accountId, limit } = transactionListQuerySchema.parse(query);
  const rows = await prisma.transaction.findMany({
    where: {
      companyId: actor.companyId,
      ...(accountId && { OR: [{ accountId }, { targetAccountId: accountId }] }),
    },
    include: txInclude,
    orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }],
    take: limit,
  });
  return rows.map(toDTO);
}

/**
 * Hesaplar arası virman.
 *  - Kaynak hesaptan `amount + fee` düşülür (masraf kaynak para biriminde).
 *  - Hedef hesaba aynı para biriminde `amount`, farklı para biriminde `targetAmount` eklenir.
 *  - Farklı para biriminde hedef tutar verilmezse parite kurundan hesaplanır
 *    (kur gösterimi: lib/fx.ts → fxPair).
 *  - Transaction.exchangeRate her zaman kaynak para biriminin TL kurudur (raporlama tutarlılığı).
 *  - Kayıt + iki bakiye güncellemesi tek bir veritabanı transaction'ında yapılır;
 *    kasa bakiyesi eksiye düşerse tamamı geri alınır.
 */
export async function createTransfer(actor: Actor, input: unknown): Promise<TransactionDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(transferSchema, input);
  const amount = new Decimal(d.amount);
  const fee = new Decimal(d.fee);

  // Kur bilgisi transaction dışında alınır (ağ çağrısı DB kilidi tutmasın).
  const fx = await getTcmbRates();

  return prisma.$transaction(
    async (tx) => {
      const accounts = await tx.account.findMany({
        where: { id: { in: [d.sourceAccountId, d.targetAccountId] }, companyId: actor.companyId },
      });
      const source = accounts.find((a) => a.id === d.sourceAccountId);
      const target = accounts.find((a) => a.id === d.targetAccountId);
      if (!source) throw new ServiceError("NOT_FOUND", "Kaynak hesap bulunamadı.", { sourceAccountId: ["Hesap bulunamadı"] });
      if (!target) throw new ServiceError("NOT_FOUND", "Hedef hesap bulunamadı.", { targetAccountId: ["Hesap bulunamadı"] });
      if (!source.isActive || !target.isActive) {
        throw new ServiceError("VALIDATION", "Pasif hesaplarla virman yapılamaz.");
      }

      const sameCurrency = source.currency === target.currency;
      let targetAmount: Decimal;
      if (sameCurrency) {
        targetAmount = amount;
      } else if (d.targetAmount) {
        targetAmount = new Decimal(d.targetAmount);
      } else if (d.exchangeRate) {
        targetAmount = convertWithPairRate(amount, source.currency, target.currency, d.exchangeRate);
      } else {
        const { base, quote } = fxPair(source.currency, target.currency);
        throw new ServiceError("VALIDATION", "Farklı para birimli hesaplar arasında kur veya hedef tutar gereklidir.", {
          exchangeRate: [`Kur girin (1 ${base} = ? ${quote})`],
        });
      }
      if (targetAmount.lte(0)) {
        throw new ServiceError("VALIDATION", "Hedef tutar sıfırdan büyük olmalıdır.", { targetAmount: ["Geçersiz tutar"] });
      }

      // Kaynak para biriminin TL kuru
      let sourceTryRate: string;
      if (source.currency === "TRY") sourceTryRate = "1";
      else if (target.currency === "TRY") sourceTryRate = round2(targetAmount).div(amount).toDecimalPlaces(6).toFixed();
      else sourceTryRate = fx.rates[source.currency].buying;

      const created = await tx.transaction.create({
        data: {
          companyId: actor.companyId,
          type: "VIRMAN",
          transactionDate: dateOnlyToDate(d.transactionDate),
          accountId: source.id,
          targetAccountId: target.id,
          amount: amount.toFixed(2),
          currency: source.currency,
          exchangeRate: sourceTryRate,
          targetAmount: sameCurrency ? null : targetAmount.toFixed(2),
          fee: fee.toFixed(2),
          description: d.description ?? `${source.name} → ${target.name} virman`,
          referenceNo: d.referenceNo,
        },
        include: txInclude,
      });

      // Atomik artırma/azaltma: eşzamanlı işlemlerde kayıp güncelleme olmaz.
      const updatedSource = await tx.account.update({
        where: { id: source.id },
        data: { currentBalance: { decrement: amount.plus(fee).toFixed(2) } },
        select: { currentBalance: true },
      });
      if (source.type === "KASA" && toDecimal(updatedSource.currentBalance).isNeg()) {
        throw new ServiceError(
          "VALIDATION",
          `Kasa bakiyesi yetersiz. Mevcut: ${toDecimal(source.currentBalance).toFixed(2)} ${source.currency}`,
          { amount: ["Kasa bakiyesini aşıyor"] },
        );
      }
      await tx.account.update({
        where: { id: target.id },
        data: { currentBalance: { increment: targetAmount.toFixed(2) } },
      });

      // Banka masrafı → "Banka Masrafları" kategorisinde ödenmiş gider kaydı.
      // Para çıkışı zaten virman hareketinde (amount + fee) gerçekleştiği için gider,
      // TransactionAllocation ile bu virmana bağlanır; hesaptan ikinci kez düşülmez.
      // Banka masrafları KDV'ye değil BSMV'ye tabidir → KDV %0.
      if (fee.gt(0)) {
        const category = await tx.expenseCategory.upsert({
          where: { companyId_name: { companyId: actor.companyId, name: BANK_FEE_CATEGORY } },
          update: {},
          create: { companyId: actor.companyId, name: BANK_FEE_CATEGORY },
        });
        const feeStr = fee.toFixed(2);
        await tx.expense.create({
          data: {
            companyId: actor.companyId,
            categoryId: category.id,
            status: "ODENDI",
            expenseDate: dateOnlyToDate(d.transactionDate),
            description: `Virman masrafı · ${source.name} → ${target.name}`,
            documentNumber: d.referenceNo,
            currency: source.currency,
            exchangeRate: sourceTryRate,
            netAmount: feeStr,
            vatRate: "0",
            vatAmount: "0",
            stopajRate: "0",
            stopajAmount: "0",
            totalAmount: feeStr,
            payableAmount: feeStr,
            paidAmount: feeStr,
            isKkeg: category.isKkegDefault,
            allocations: { create: { transactionId: created.id, amount: feeStr } },
          },
        });
      }

      return toDTO(created);
    },
    // Uzak bölge (Supabase) gecikmesi için cömert süre sınırları.
    TX_OPTIONS,
  );
}

export const BANK_FEE_CATEGORY = "Banka Masrafları";
export const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

// -----------------------------------------------------------------------------
// Tahsilat / ödeme çekirdeği (fatura ve gider servisleri kullanır)
// -----------------------------------------------------------------------------

export type PaymentParams = {
  companyId: string;
  type: "TAHSILAT" | "ODEME";
  accountId: string;
  contactId: string | null;
  /** Kapatılan belgenin para birimi. */
  documentCurrency: CurrencyCode;
  /** Belge para biriminde kapatılan tutar. */
  amount: Decimal;
  /** Hesap para birimi belgeden farklıysa hesaba giren/çıkan tutar. */
  accountAmount: Decimal | null;
  transactionDate: string;
  description: string | null;
  referenceNo: string | null;
  allocation: { invoiceId: string } | { expenseId: string };
  rates: FxRates["rates"];
  /** Banka ekstresinden içe aktarıldıysa satır parmak izi (hesap başına benzersiz). */
  importHash?: string | null;
};

/** Belgeye (fatura / gider) ödeme parametreleri — `payInvoiceTx` / `payExpenseTx`. */
export type DocumentPaymentParams = {
  accountId: string;
  /** Belge para biriminde kapatılan tutar */
  amount: Decimal;
  accountAmount: Decimal | null;
  transactionDate: string;
  description: string | null;
  referenceNo: string | null;
  rates: FxRates["rates"];
  importHash?: string | null;
};

/**
 * Verilen DB transaction'ı içinde: Transaction + TransactionAllocation oluşturur ve
 * hesap bakiyesini günceller (TAHSILAT +, ODEME −). Belgenin paidAmount/durum
 * güncellemesi çağıran serviste aynı transaction içinde yapılır.
 */
export async function recordPaymentTx(tx: Prisma.TransactionClient, p: PaymentParams): Promise<TransactionDTO> {
  const account = await tx.account.findFirst({ where: { id: p.accountId, companyId: p.companyId } });
  if (!account) throw new ServiceError("NOT_FOUND", "Hesap bulunamadı.", { accountId: ["Hesap bulunamadı"] });
  if (!account.isActive) throw new ServiceError("VALIDATION", "Pasif hesaba işlem yapılamaz.", { accountId: ["Hesap pasif"] });

  let moved: Decimal;
  if (account.currency === p.documentCurrency) {
    moved = p.amount;
  } else if (p.accountAmount) {
    moved = p.accountAmount;
  } else {
    throw new ServiceError("VALIDATION", "Hesap ile belge para birimi farklı; hesap tutarını girin.", {
      accountAmount: [`${account.currency} cinsinden hesaba ${p.type === "TAHSILAT" ? "giren" : "çıkan"} tutarı girin`],
    });
  }

  // Hareketin TL kuru (raporlama ve cari bakiye için).
  let tryRate: string;
  if (account.currency === "TRY") tryRate = "1";
  else if (p.documentCurrency === "TRY") tryRate = p.amount.div(moved).toDecimalPlaces(6).toFixed();
  else tryRate = p.rates[account.currency].buying;

  const created = await tx.transaction.create({
    data: {
      companyId: p.companyId,
      type: p.type,
      transactionDate: dateOnlyToDate(p.transactionDate),
      accountId: account.id,
      contactId: p.contactId,
      amount: moved.toFixed(2),
      currency: account.currency,
      exchangeRate: tryRate,
      description: p.description,
      referenceNo: p.referenceNo,
      importHash: p.importHash ?? null,
      allocations: { create: { ...p.allocation, amount: p.amount.toFixed(2) } },
    },
    include: txInclude,
  });

  const updated = await tx.account.update({
    where: { id: account.id },
    data: {
      currentBalance: p.type === "TAHSILAT" ? { increment: moved.toFixed(2) } : { decrement: moved.toFixed(2) },
    },
    select: { currentBalance: true },
  });
  if (p.type === "ODEME" && account.type === "KASA" && toDecimal(updated.currentBalance).isNeg()) {
    throw new ServiceError(
      "VALIDATION",
      `Kasa bakiyesi yetersiz. Mevcut: ${toDecimal(account.currentBalance).toFixed(2)} ${account.currency}`,
      { amount: ["Kasa bakiyesini aşıyor"] },
    );
  }
  return toDTO(created);
}

/** Bir ödeme hareketini geri alır (hesap bakiyesini düzeltir ve hareketi siler). */
export async function reversePaymentTx(tx: Prisma.TransactionClient, transactionId: string) {
  const t = await tx.transaction.findUniqueOrThrow({ where: { id: transactionId } });
  if (t.type === "VIRMAN") throw new ServiceError("CONFLICT", "Virman hareketi bu yolla geri alınamaz.");
  await tx.account.update({
    where: { id: t.accountId },
    data: {
      currentBalance: t.type === "TAHSILAT" ? { decrement: toDecimal(t.amount).toFixed(2) } : { increment: toDecimal(t.amount).toFixed(2) },
    },
  });
  await tx.transaction.delete({ where: { id: t.id } }); // allocation'lar cascade ile silinir
}
