/**
 * YERNEX AI — uygulama içi finans asistanı.
 *
 * Akış: mesaj → ParsedIntent (LLM varsa Claude structured output, yoksa/başarısızsa
 * deterministik Türkçe ayrıştırıcı) → şirket verisiyle eşleştirme → AiResponse.
 *  - Yazma niyetleri (fatura, gider, cari, virman) kayıt OLUŞTURMAZ; ilgili formu
 *    ön doldurulmuş açtırır, kullanıcı kontrol edip kaydeder.
 *  - Finansal sorgular report.service ile canlı veriden yanıtlanır (LLM rakam üretmez).
 *  - İzleyici (VIEWER) yazma niyetlerinde reddedilir ve okuma ekranına yönlendirilir.
 */
import { z } from "zod";
import { Decimal, formatMoney, round2, type CurrencyCode } from "@/lib/money";
import { monthLabel } from "@/lib/report-calc";
import { formatDateTr } from "@/lib/labels";
import { todayIstanbul } from "@/lib/validations/common";
import { describeTaxNumber } from "@/lib/validations/contact";
import {
  TAX_DISCLAIMER,
  answerTaxQuestion,
  guessCategory,
  kkegLikely,
  matchByName,
  parseIntent,
  type ParseContext,
} from "@/lib/ai/intent-parser";
import { AI_COMMANDS, emptyIntent, type AiAction, type AiResponse, type ParsedIntent } from "@/lib/ai/types";
import { authorize, parseOrThrow, type Actor } from "./context";
import { listContactOptions, type ContactOption } from "./contact.service";
import { listExpenseCategories } from "./expense.service";
import { listAccounts } from "./account.service";
import { getCashForecast, getKkegSummary, getOverdueReceivables, getVatSummary } from "./report.service";
import { llmEnabled, parseWithLlm } from "./ai-llm";
import { buildAiCompanyContext } from "./ai-context.service";

export const aiAssistantInputSchema = z.object({
  message: z.string({ error: "Mesaj gerekli" }).trim().min(1, "Mesaj boş olamaz").max(1000, "Mesaj en fazla 1000 karakter olabilir"),
  command: z.enum(AI_COMMANDS).optional(),
});

const tr = (d: Decimal.Value) => new Decimal(d).toFixed(2).replace(".", ",");
const money = (v: Decimal.Value, c: CurrencyCode = "TRY") => formatMoney(v, c);
const CONTACT_TYPE_LABEL = { MUSTERI: "Müşteri", TEDARIKCI: "Tedarikçi", HER_IKISI: "Müşteri + Tedarikçi" } as const;

const WRITE_INTENTS = new Set(["CREATE_INVOICE", "ADD_EXPENSE", "ADD_CONTACT", "RECORD_TRANSFER"]);
const READ_ROUTE: Record<string, { route: string; label: string }> = {
  CREATE_INVOICE: { route: "/satislar", label: "Faturaları görüntüle" },
  ADD_EXPENSE: { route: "/giderler", label: "Giderleri görüntüle" },
  ADD_CONTACT: { route: "/cariler", label: "Carileri görüntüle" },
  RECORD_TRANSFER: { route: "/kasa-banka", label: "Hesapları görüntüle" },
};

async function loadContext(actor: Actor): Promise<ParseContext & { contactOptions: ContactOption[] }> {
  const [contacts, categories, accounts] = await Promise.all([
    listContactOptions(actor),
    listExpenseCategories(actor),
    listAccounts(actor),
  ]);
  return { contacts, contactOptions: contacts, categories, accounts };
}

export async function runAssistant(actor: Actor, input: unknown): Promise<AiResponse> {
  const { message, command } = parseOrThrow(aiAssistantInputSchema, input);
  const member = await authorize(actor, "read");
  const canWrite = member.role !== "VIEWER";

  // Hızlı komutlar: ayrıştırmadan doğrudan canlı sorgu
  if (command) {
    return answerQuery(actor, { ...emptyIntent("QUERY_FINANCIALS"), query: command }, "rules", message);
  }

  const ctx = await loadContext(actor);
  let parsed: ParsedIntent | null = null;
  let source: AiResponse["source"] = "rules";
  if (llmEnabled()) {
    const companyContext = await buildAiCompanyContext(actor);
    parsed = await parseWithLlm(message, ctx, todayIstanbul(), undefined, { companyContext });
    if (parsed) source = "llm";
  }
  parsed ??= parseIntent(message, ctx);

  if (WRITE_INTENTS.has(parsed.intent) && !canWrite) {
    const target = READ_ROUTE[parsed.intent];
    return {
      intent: parsed.intent,
      query: null,
      source,
      denied: true,
      reply: "Salt okunur (İzleyici) yetkiniz olduğu için kayıt oluşturamıyorum. İlgili listeyi açabilir, raporları inceleyebilirsiniz.",
      steps: ["Yazma işlemleri için şirket yöneticinizden rol değişikliği isteyin."],
      action: { kind: "navigate", route: target.route, label: target.label, auto: false },
    };
  }

  switch (parsed.intent) {
    case "CREATE_INVOICE":
      return invoiceResponse(parsed, ctx, source);
    case "ADD_EXPENSE":
      return expenseResponse(parsed, message, ctx, source);
    case "ADD_CONTACT":
      return contactResponse(parsed, source);
    case "RECORD_TRANSFER":
      return transferResponse(parsed, ctx, source);
    case "QUERY_FINANCIALS":
      return answerQuery(actor, parsed, source, message);
    default:
      return unknownResponse(source);
  }
}

// -----------------------------------------------------------------------------
// Yazma niyetleri → form ön doldurma
// -----------------------------------------------------------------------------

function netOf(amount: Decimal, vatRate: number, included: boolean) {
  return included ? round2(amount.div(new Decimal(1).plus(new Decimal(vatRate).div(100)))) : round2(amount);
}

function invoiceResponse(p: ParsedIntent, ctx: Awaited<ReturnType<typeof loadContext>>, source: AiResponse["source"]): AiResponse {
  const direction = p.direction ?? "SATIS";
  const kind = direction === "SATIS" ? "MUSTERI" : "TEDARIKCI";
  const pool = ctx.contactOptions.filter((c) => c.type === kind || c.type === "HER_IKISI");
  const contact = matchByName(p.contactName, pool);
  const vatRate = p.vatRate ?? 20;
  const currency = (p.currency ?? contact?.currency ?? "TRY") as CurrencyCode;
  const quantity = p.quantity && new Decimal(p.quantity).gt(0) ? new Decimal(p.quantity) : new Decimal(1);
  const unit = p.amount ? netOf(new Decimal(p.amount), vatRate, p.vatIncluded === true) : null;
  const label = direction === "SATIS" ? "satış" : "alış";

  const steps = [
    contact
      ? `Cari: ${contact.name}${direction === "SATIS" ? ` · ${contact.isEInvoiceUser ? "e-Fatura" : "e-Arşiv"}` : ""}`
      : p.contactName
        ? `“${p.contactName}” cari listesinde yok; formda seçin veya önce cari kartı açın.`
        : "Cari belirtilmedi; formda seçin.",
    `Kalem: ${p.description ?? "(ad girin)"} · ${quantity.toString()} × ${unit ? money(unit, currency) : "fiyat girin"} + %${vatRate} KDV${p.vatIncluded ? " (KDV dahil tutardan ayrıştırıldı)" : ""}`,
  ];
  if (unit) {
    const net = round2(unit.mul(quantity));
    steps.push(`Tahmini toplam ${money(round2(net.mul(1 + vatRate / 100)), currency)} — kontrol edip taslak veya onaylı kaydedin.`);
  }

  return {
    intent: "CREATE_INVOICE",
    query: null,
    source,
    reply: `Yeni ${label} faturası formunu ön doldurulmuş olarak açıyorum.`,
    steps,
    action: {
      kind: "invoice",
      auto: true,
      route: direction === "ALIS" ? "/satislar/yeni?yon=alis" : "/satislar/yeni",
      prefill: {
        direction,
        contactId: contact?.id,
        itemName: p.description ?? undefined,
        quantity: quantity.toString().replace(".", ","),
        unitPrice: unit ? tr(unit) : undefined,
        currency,
        vatRate: String(vatRate),
      },
    },
  };
}

function expenseResponse(p: ParsedIntent, message: string, ctx: ParseContext, source: AiResponse["source"]): AiResponse {
  const category = matchByName(p.categoryName, ctx.categories) ?? guessCategory(message, ctx.categories);
  const kkeg = kkegLikely(message, category);
  const isKkeg = p.kkegHint === true || kkeg.likely;
  const vatRate = p.vatRate ?? 20;
  // Fişler genellikle KDV dahil yazılır; "+KDV / KDV hariç" denmedikçe dahil kabul edilir.
  const included = p.vatIncluded ?? true;
  const currency = (p.currency ?? "TRY") as CurrencyCode;
  const paidNow = p.paidNow ?? true;
  const net = p.amount ? netOf(new Decimal(p.amount), vatRate, included) : null;

  return {
    intent: "ADD_EXPENSE",
    query: null,
    source,
    reply: "Gider formunu ön doldurulmuş olarak açıyorum.",
    steps: [
      `Kategori: ${category?.name ?? "belirlenemedi — formda seçin"}`,
      net
        ? `${money(p.amount!, currency)} ${included ? `KDV dahil → net ${money(net, currency)}` : "net"} + %${vatRate} KDV`
        : "Tutar bulunamadı; formda girin.",
      `${isKkeg ? `KKEG olabilir${kkeg.reason ? ` (${kkeg.reason})` : ""} — KDV'si indirilemez` : "KKEG değil (indirilebilir)"} · ${paidNow ? "Peşin ödendi" : "Vadeli / ödenmedi"}`,
    ],
    action: {
      kind: "expense",
      auto: true,
      route: "/giderler",
      prefill: {
        categoryId: category?.id,
        description: p.description ?? undefined,
        netAmount: net ? tr(net) : undefined,
        currency,
        vatRate: String(vatRate),
        isKkeg,
        paidNow,
      },
    },
  };
}

function contactResponse(p: ParsedIntent, source: AiResponse["source"]): AiResponse {
  const type = p.contactType ?? "MUSTERI";
  const tax = p.taxNumber ? describeTaxNumber(p.taxNumber) : null;
  const name = p.contactName?.replace(/\bA\.Ş$/i, "A.Ş.").replace(/\bŞti$/i, "Şti.") ?? null;
  return {
    intent: "ADD_CONTACT",
    query: null,
    source,
    reply: `Yeni ${CONTACT_TYPE_LABEL[type].toLocaleLowerCase("tr-TR")} kartını ön doldurulmuş olarak açıyorum.`,
    steps: [
      `Unvan: ${name ?? "(formda girin)"}`,
      `Tip: ${CONTACT_TYPE_LABEL[type]}`,
      tax ? `${p.taxNumber}: ${tax.label}` : "VKN/TCKN belirtilmedi (opsiyonel).",
    ],
    action: {
      kind: "contact",
      auto: true,
      route: "/cariler",
      prefill: { name: name ?? undefined, type, taxNumber: p.taxNumber ?? undefined },
    },
  };
}

function transferResponse(p: ParsedIntent, ctx: ParseContext, source: AiResponse["source"]): AiResponse {
  const accounts = ctx.accounts as Awaited<ReturnType<typeof listAccounts>>;
  const src = matchByName(p.sourceAccount, accounts);
  const dst = matchByName(p.targetAccount, accounts.filter((a) => a.id !== src?.id));
  const amount = p.amount ? new Decimal(p.amount) : null;
  const steps = [
    `${src?.name ?? "Kaynak hesap seçin"} → ${dst?.name ?? "hedef hesap seçin"}`,
    amount ? `Tutar: ${money(amount, src?.currency ?? (p.currency as CurrencyCode) ?? "TRY")}` : "Tutar bulunamadı; formda girin.",
  ];
  if (src && dst && src.currency !== dst.currency) steps.push(`Dövizli virman: ${src.currency}/${dst.currency} kurunu formda kontrol edin.`);
  else if (p.currency && src && p.currency !== src.currency) steps.push(`Dikkat: tutar ${p.currency} yazıldı, kaynak hesap ${src.currency}.`);
  else steps.push("Banka masrafı varsa formda ekleyin.");

  return {
    intent: "RECORD_TRANSFER",
    query: null,
    source,
    reply: accounts.length < 2 ? "Virman için en az iki hesap gerekir; Kasa & Banka ekranını açıyorum." : "Virman formunu ön doldurulmuş olarak açıyorum.",
    steps,
    action: {
      kind: "transfer",
      auto: true,
      route: "/kasa-banka",
      prefill: { amount: amount ? tr(amount) : undefined, sourceAccountId: src?.id, targetAccountId: dst?.id },
    },
  };
}

// -----------------------------------------------------------------------------
// Sorgular → canlı veri
// -----------------------------------------------------------------------------

async function answerQuery(actor: Actor, p: ParsedIntent, source: AiResponse["source"], message: string): Promise<AiResponse> {
  const base = { intent: "QUERY_FINANCIALS" as const, source };
  const link = (route: string, label: string): AiAction => ({ kind: "navigate", route, label, auto: false });

  switch (p.query) {
    case "VAT": {
      const v = await getVatSummary(actor);
      const payable = v.kind === "ODENECEK";
      return {
        ...base,
        query: "VAT",
        reply: `${monthLabel(v.month, true)} için tahmini ${payable ? "ödenecek KDV" : "devreden KDV"}: ${money(v.amount)}.`,
        steps: [
          `Hesaplanan KDV (tevkifat sonrası): ${money(v.outputVat)}`,
          `İndirilecek KDV (alış + KKEG dışı giderler): ${money(v.inputVat)}`,
          payable ? "Beyan ve ödeme: izleyen ayın 28'ine kadar." : "Fark sonraki aya devreder; ödeme çıkmaz.",
        ],
        data: { kind: v.kind, amount: v.amount, outputVat: v.outputVat, inputVat: v.inputVat, month: v.month },
        action: link("/raporlar", "Mali müşavir raporunu aç"),
      };
    }
    case "OVERDUE": {
      const o = await getOverdueReceivables(actor, 3);
      return {
        ...base,
        query: "OVERDUE",
        reply:
          o.count === 0
            ? "Vadesi geçmiş tahsil edilmemiş faturanız yok."
            : `${o.count} faturanın vadesi geçmiş; toplam ${money(o.amountTry)} tahsil edilmeyi bekliyor.`,
        steps: o.items.map(
          (i) => `${i.contactName} · ${i.invoiceNumber ?? "numarasız"} · ${i.overdueDays} gün gecikme · ${money(i.remaining, i.currency as CurrencyCode)}`,
        ),
        data: { count: o.count, amountTry: o.amountTry },
        action: link("/satislar?durum=gecikmis", "Gecikmiş faturaları aç"),
      };
    }
    case "CASHFLOW":
    case "CASH":
    case "RUNWAY": {
      const f = await getCashForecast(actor, 30);
      if (p.query === "CASH") {
        return {
          ...base,
          query: "CASH",
          reply: `Net nakit durumunuz ${money(f.cash.netCashTry)} (${f.cash.accountCount} hesap, TCMB alış kuruyla).`,
          steps: [`Kasa, banka & POS: ${money(f.cash.liquidTry)}`, `Kredi kartları: ${money(f.cash.cardTry)}`],
          data: { netCashTry: f.cash.netCashTry, liquidTry: f.cash.liquidTry, cardTry: f.cash.cardTry },
          action: link("/kasa-banka", "Kasa & Banka'yı aç"),
        };
      }
      if (p.query === "RUNWAY") {
        const b = f.burn;
        return {
          ...base,
          query: "RUNWAY",
          reply: b.sustainable
            ? `Son 3 ayda nakit üretiyorsunuz: aylık ortalama ${money(new Decimal(b.monthlyNetBurn).abs())} net fazla — runway sınırsız.`
            : `Mevcut yakım hızıyla yaklaşık ${b.runwayMonths!.replace(".", ",")} ay runway'iniz var.`,
          steps: [
            `Net nakit: ${money(f.cash.netCashTry)}`,
            `Ort. aylık gelir ${money(b.avgIncome)} · gider ${money(b.avgExpense)} (KDV hariç)`,
            `Dönem: ${monthLabel(b.months[0])} – ${monthLabel(b.months[b.months.length - 1])}`,
          ],
          data: { runwayMonths: b.runwayMonths, monthlyNetBurn: b.monthlyNetBurn, sustainable: b.sustainable ? 1 : 0, netCashTry: f.cash.netCashTry },
          action: link("/", "Genel bakışı aç"),
        };
      }
      return {
        ...base,
        query: "CASHFLOW",
        reply: `${formatDateTr(f.to)} itibarıyla tahmini nakit: ${money(f.projectedTry)}.`,
        steps: [
          `Bugünkü net nakit: ${money(f.cash.netCashTry)}`,
          `+ ${money(f.inflowTry)} tahsilat (${f.inflowCount} fatura) − ${money(f.outflowTry)} ödeme (${f.outflowCount} belge)`,
          `Kayıtsız düzenli giderler hariç; son 3 ay ort. gider ${money(f.burn.avgExpense)}/ay.`,
        ],
        data: {
          netCashTry: f.cash.netCashTry,
          inflowTry: f.inflowTry,
          outflowTry: f.outflowTry,
          projectedTry: f.projectedTry,
          to: f.to,
        },
        action: link("/kasa-banka", "Kasa & Banka'yı aç"),
      };
    }
    case "KKEG": {
      const k = await getKkegSummary(actor);
      const year = k.period.from.slice(0, 4);
      return {
        ...base,
        query: "KKEG",
        reply:
          k.count === 0
            ? `${year} yılında KKEG olarak işaretlenmiş gider yok.`
            : `${year} yılında ${k.count} KKEG kaydı var; toplam ${money(k.totalTry)} (KDV dahil). Bu tutar kurumlar vergisi matrahına eklenir.`,
        steps: k.byCategory.slice(0, 3).map((c) => `${c.category}: ${money(c.totalTry)} (${c.count} kayıt, indirilemeyen KDV ${money(c.vatTry)})`),
        data: { count: k.count, totalTry: k.totalTry, netTry: k.netTry, vatTry: k.vatTry },
        action: link(`/raporlar?bas=${k.period.from}&bit=${k.period.to}`, "Yıllık raporu aç"),
      };
    }
    case "TAX_QA": {
      const answer = p.answer ?? answerTaxQuestion(message);
      if (!answer) return unknownResponse(source);
      return { ...base, query: "TAX_QA", reply: answer, steps: [TAX_DISCLAIMER], action: null };
    }
    default:
      return unknownResponse(source);
  }
}

function unknownResponse(source: AiResponse["source"]): AiResponse {
  return {
    intent: "UNKNOWN",
    query: null,
    source,
    reply: "Bunu tam anlayamadım. Fatura, gider, cari, virman işlemleri veya KDV, alacak, nakit akışı ve KKEG soruları için yardımcı olabilirim.",
    steps: [
      "“Acme'ye 15.000 TL + KDV danışmanlık faturası kes”",
      "“Ofis kirası 25.000 TL ödedim”",
      "“Bu ay ne kadar KDV ödeyeceğim?”",
    ],
    action: null,
  };
}
