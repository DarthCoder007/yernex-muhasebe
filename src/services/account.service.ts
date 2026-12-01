import type { Account } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { Decimal, round2, toDecimal, type CurrencyCode } from "@/lib/money";
import { tryValuationRate } from "@/lib/fx";
import { accountSchema } from "@/lib/validations/account";
import { getTcmbRates, type FxRates } from "./exchange-rate.service";
import { authorize, parseOrThrow, type Actor } from "./context";

export type AccountDTO = {
  id: string;
  name: string;
  type: Account["type"];
  currency: CurrencyCode;
  bankName: string | null;
  iban: string | null;
  openingBalance: string;
  currentBalance: string;
  isActive: boolean;
  createdAt: string;
};

function toDTO(a: Account): AccountDTO {
  return {
    id: a.id,
    name: a.name,
    type: a.type,
    currency: a.currency,
    bankName: a.bankName,
    iban: a.iban,
    openingBalance: toDecimal(a.openingBalance).toFixed(2),
    currentBalance: toDecimal(a.currentBalance).toFixed(2),
    isActive: a.isActive,
    createdAt: a.createdAt.toISOString(),
  };
}

const TYPE_ORDER = { KASA: 0, BANKA: 1, KREDI_KARTI: 2, POS: 3 } as const;

export async function listAccounts(actor: Actor, opts: { includeInactive?: boolean } = {}): Promise<AccountDTO[]> {
  await authorize(actor, "read");
  const accounts = await prisma.account.findMany({
    where: { companyId: actor.companyId, ...(opts.includeInactive ? {} : { isActive: true }) },
    orderBy: [{ createdAt: "asc" }],
  });
  return accounts
    .sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type])
    .map(toDTO);
}

export type AccountsSummary = {
  accounts: AccountDTO[];
  /** Para birimi bazında bakiye toplamları (kendi biriminde). */
  totalsByCurrency: Record<CurrencyCode, string>;
  /** Tüm hesapların TCMB döviz alış kuru ile TL karşılığı (kredi kartı borçları düşülmüş net pozisyon). */
  totalTry: string;
  fx: FxRates;
};

export async function getAccountsSummary(actor: Actor): Promise<AccountsSummary> {
  const [accounts, fx] = await Promise.all([listAccounts(actor), getTcmbRates()]);

  const totals: Record<CurrencyCode, Decimal> = { TRY: new Decimal(0), USD: new Decimal(0), EUR: new Decimal(0) };
  for (const a of accounts) totals[a.currency] = totals[a.currency].plus(a.currentBalance);

  const totalTry = (Object.keys(totals) as CurrencyCode[]).reduce(
    (sum, c) => sum.plus(round2(totals[c].mul(tryValuationRate(c, fx.rates)))),
    new Decimal(0),
  );

  return {
    accounts,
    totalsByCurrency: { TRY: totals.TRY.toFixed(2), USD: totals.USD.toFixed(2), EUR: totals.EUR.toFixed(2) },
    totalTry: totalTry.toFixed(2),
    fx,
  };
}

export async function createAccount(actor: Actor, input: unknown): Promise<AccountDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(accountSchema, input);
  const account = await prisma.account.create({
    data: {
      companyId: actor.companyId,
      name: d.name,
      type: d.type,
      currency: d.currency,
      bankName: d.bankName,
      iban: d.iban,
      openingBalance: d.openingBalance,
      currentBalance: d.openingBalance,
    },
  });
  return toDTO(account);
}
