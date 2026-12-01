/**
 * TÜRKİYE VERGİ HESAPLAMA MOTORU
 * ------------------------------------------------------------------
 * Saf fonksiyonlar: veritabanı, ağ veya framework bağımlılığı yoktur.
 * Hem sunucuda (fatura kaydı) hem istemcide (canlı vergi özeti) aynı
 * kod çalışır; böylece ekranda görülen tutar ile kaydedilen tutar aynıdır.
 *
 * Hesaplama sırası (satır bazında, her adım 2 haneye ROUND_HALF_UP):
 *   brüt          = miktar × birim fiyat
 *   iskonto       = brüt × iskonto oranı
 *   matrah        = brüt − iskonto                 (KDV hariç satır tutarı)
 *   KDV           = matrah × KDV oranı
 *   tevkifat      = KDV × tevkifat oranı           (alıcının beyan edeceği pay)
 *   satıcı KDV'si = KDV − tevkifat                 (satıcının tahsil edeceği pay)
 *   satır toplamı = matrah + KDV
 *
 * Belge toplamları satırların yuvarlanmış tutarlarının toplamıdır (e-Fatura UBL
 * ile uyumlu). Stopaj belge düzeyinde, KDV hariç matrah üzerinden hesaplanır:
 *   genel toplam     = matrah toplamı + KDV toplamı
 *   ödenecek tutar   = genel toplam − tevkifat − stopaj
 */
import { Decimal, round2 } from "@/lib/money";

// -----------------------------------------------------------------------------
// Sabitler
// -----------------------------------------------------------------------------

export const VAT_RATES = [0, 1, 10, 20] as const;
export type VatRate = (typeof VAT_RATES)[number];

/** GİB KDV tevkifat kodları (KDV Genel Uygulama Tebliği I/C-2.1.3). Oranlar mevzuat değişikliklerinde güncellenmelidir. */
export const TEVKIFAT_CODES = [
  { code: "601", ratio: "4/10", label: "Yapım işleri ile mühendislik-mimarlık ve etüt-proje hizmetleri" },
  { code: "602", ratio: "9/10", label: "Etüt, plan-proje, danışmanlık, denetim vb. hizmetler" },
  { code: "603", ratio: "7/10", label: "Makine, teçhizat, demirbaş ve taşıt tadil, bakım ve onarım" },
  { code: "604", ratio: "5/10", label: "Yemek servis hizmeti" },
  { code: "605", ratio: "5/10", label: "Organizasyon hizmeti" },
  { code: "606", ratio: "9/10", label: "İşgücü temin hizmetleri" },
  { code: "607", ratio: "9/10", label: "Özel güvenlik hizmeti" },
  { code: "608", ratio: "9/10", label: "Yapı denetim hizmetleri" },
  { code: "609", ratio: "7/10", label: "Fason tekstil, konfeksiyon, çanta ve ayakkabı dikim işleri" },
  { code: "610", ratio: "9/10", label: "Turistik mağazalara müşteri bulma/götürme hizmetleri" },
  { code: "611", ratio: "9/10", label: "Spor kulüplerinin yayın, reklam ve isim hakkı gelirleri" },
  { code: "612", ratio: "9/10", label: "Temizlik hizmeti" },
  { code: "613", ratio: "9/10", label: "Çevre ve bahçe bakım hizmetleri" },
  { code: "614", ratio: "5/10", label: "Servis taşımacılığı hizmeti" },
  { code: "615", ratio: "7/10", label: "Her türlü baskı ve basım hizmetleri" },
  { code: "624", ratio: "2/10", label: "Yük taşımacılığı hizmeti" },
  { code: "625", ratio: "3/10", label: "Ticari reklam hizmetleri" },
] as const;
export type TevkifatCode = (typeof TEVKIFAT_CODES)[number]["code"];

/** %0 KDV'li satırlarda zorunlu GİB istisna kodları (yaygın olanlar). */
export const VAT_EXEMPTION_CODES = [
  { code: "301", label: "11/1-a Mal ihracatı" },
  { code: "302", label: "11/1-a Hizmet ihracatı" },
  { code: "311", label: "14/1 Uluslararası taşımacılık" },
  { code: "350", label: "Diğer istisnalar" },
  { code: "351", label: "KDV – İstisna olmayan diğer" },
] as const;
export type VatExemptionCode = (typeof VAT_EXEMPTION_CODES)[number]["code"];

/** Yaygın stopaj (GVK 94) oranları: serbest meslek ve kira %20. */
export const STOPAJ_PRESETS = [0, 15, 17, 20] as const;

/** UN/ECE Rec. 20 birim kodları (e-Fatura). */
export const UNIT_CODES = [
  { code: "C62", label: "Adet" },
  { code: "HUR", label: "Saat" },
  { code: "DAY", label: "Gün" },
  { code: "MON", label: "Ay" },
  { code: "ANN", label: "Yıl" },
  { code: "KGM", label: "Kg" },
  { code: "LTR", label: "Litre" },
  { code: "MTR", label: "Metre" },
  { code: "MTK", label: "m²" },
  { code: "SET", label: "Set" },
  { code: "KWH", label: "kWh" },
] as const;

// -----------------------------------------------------------------------------
// Tevkifat oranı yardımcıları
// -----------------------------------------------------------------------------

/** "7/10" → Decimal(0.7). "0.7" de kabul edilir. */
export function parseTevkifatRatio(value: string): Decimal {
  const m = value.trim().match(/^(\d{1,2})\s*\/\s*10$/);
  const d = m ? new Decimal(m[1]).div(10) : new Decimal(value.trim().replace(",", "."));
  if (d.lt(0) || d.gt(1)) throw new TaxEngineError("Tevkifat oranı 0 ile 10/10 arasında olmalıdır");
  return d;
}

/** Decimal(0.7) → "7/10" */
export function formatTevkifatRatio(rate: Decimal.Value): string {
  const d = new Decimal(rate);
  if (d.isZero()) return "—";
  const tenths = d.mul(10);
  return tenths.isInteger() ? `${tenths.toFixed(0)}/10` : `%${d.mul(100).toDecimalPlaces(2).toFixed()}`;
}

export function tevkifatRateForCode(code: string): Decimal | null {
  const found = TEVKIFAT_CODES.find((t) => t.code === code);
  return found ? parseTevkifatRatio(found.ratio) : null;
}

// -----------------------------------------------------------------------------
// Hesaplama
// -----------------------------------------------------------------------------

export class TaxEngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaxEngineError";
  }
}

export type TaxLineInput = {
  quantity: Decimal.Value;
  unitPrice: Decimal.Value;
  /** Yüzde (0–100). */
  discountRate?: Decimal.Value | null;
  vatRate: Decimal.Value;
  /** Kesir (0–1), örn. 0.7 = 7/10. */
  tevkifatRate?: Decimal.Value | null;
};

export type TaxLineResult = {
  gross: Decimal;
  discountAmount: Decimal;
  lineSubtotal: Decimal;
  vatRate: number;
  vatAmount: Decimal;
  tevkifatRate: Decimal;
  tevkifatAmount: Decimal;
  sellerVatAmount: Decimal;
  lineTotal: Decimal;
};

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export function calculateLine(input: TaxLineInput, index = 0): TaxLineResult {
  const where = `Satır ${index + 1}`;
  const quantity = new Decimal(input.quantity);
  const unitPrice = new Decimal(input.unitPrice);
  const discountRate = new Decimal(input.discountRate ?? 0);
  const vatRate = new Decimal(input.vatRate);
  const tevkifatRate = new Decimal(input.tevkifatRate ?? 0);

  if (quantity.lte(0)) throw new TaxEngineError(`${where}: miktar sıfırdan büyük olmalıdır`);
  if (unitPrice.isNeg()) throw new TaxEngineError(`${where}: birim fiyat negatif olamaz`);
  if (discountRate.isNeg() || discountRate.gt(HUNDRED)) throw new TaxEngineError(`${where}: iskonto oranı %0–%100 arasında olmalıdır`);
  if (!(VAT_RATES as readonly number[]).includes(vatRate.toNumber())) {
    throw new TaxEngineError(`${where}: KDV oranı %0, %1, %10 veya %20 olmalıdır`);
  }
  if (tevkifatRate.isNeg() || tevkifatRate.gt(1)) throw new TaxEngineError(`${where}: tevkifat oranı 0 ile 10/10 arasında olmalıdır`);
  if (vatRate.isZero() && !tevkifatRate.isZero()) throw new TaxEngineError(`${where}: KDV'siz satırda tevkifat uygulanamaz`);

  const gross = round2(quantity.mul(unitPrice));
  const discountAmount = round2(gross.mul(discountRate).div(HUNDRED));
  const lineSubtotal = gross.minus(discountAmount);
  const vatAmount = round2(lineSubtotal.mul(vatRate).div(HUNDRED));
  const tevkifatAmount = round2(vatAmount.mul(tevkifatRate));

  return {
    gross,
    discountAmount,
    lineSubtotal,
    vatRate: vatRate.toNumber(),
    vatAmount,
    tevkifatRate,
    tevkifatAmount,
    sellerVatAmount: vatAmount.minus(tevkifatAmount),
    lineTotal: lineSubtotal.plus(vatAmount),
  };
}

export type VatBreakdownRow = {
  vatRate: number;
  /** Bu orana tabi matrah (KDV hariç). */
  base: Decimal;
  vatAmount: Decimal;
  tevkifatAmount: Decimal;
};

export type InvoiceTotals = {
  lines: TaxLineResult[];
  /** İskonto öncesi brüt toplam. */
  subtotal: Decimal;
  discountTotal: Decimal;
  /** KDV matrahı = subtotal − discountTotal. */
  netSubtotal: Decimal;
  vatTotal: Decimal;
  tevkifatTotal: Decimal;
  sellerVatTotal: Decimal;
  stopajRate: Decimal;
  stopajTotal: Decimal;
  /** Matrah + KDV (faturanın genel toplamı). */
  grandTotal: Decimal;
  /** Genel toplam − tevkifat − stopaj (tahsil edilecek / ödenecek net tutar). */
  payableTotal: Decimal;
  /** KDV oranına göre artan sırada kırılım. */
  vatBreakdown: VatBreakdownRow[];
};

export function calculateInvoice(input: { lines: TaxLineInput[]; stopajRate?: Decimal.Value | null }): InvoiceTotals {
  if (input.lines.length === 0) throw new TaxEngineError("Fatura en az bir satır içermelidir");
  const stopajRate = new Decimal(input.stopajRate ?? 0);
  if (stopajRate.isNeg() || stopajRate.gt(HUNDRED)) throw new TaxEngineError("Stopaj oranı %0–%100 arasında olmalıdır");

  const lines = input.lines.map((l, i) => calculateLine(l, i));
  const sum = (pick: (l: TaxLineResult) => Decimal) => lines.reduce((acc, l) => acc.plus(pick(l)), ZERO);

  const subtotal = sum((l) => l.gross);
  const discountTotal = sum((l) => l.discountAmount);
  const netSubtotal = sum((l) => l.lineSubtotal);
  const vatTotal = sum((l) => l.vatAmount);
  const tevkifatTotal = sum((l) => l.tevkifatAmount);
  const stopajTotal = round2(netSubtotal.mul(stopajRate).div(HUNDRED));
  const grandTotal = netSubtotal.plus(vatTotal);

  const byRate = new Map<number, VatBreakdownRow>();
  for (const l of lines) {
    const row = byRate.get(l.vatRate) ?? { vatRate: l.vatRate, base: ZERO, vatAmount: ZERO, tevkifatAmount: ZERO };
    byRate.set(l.vatRate, {
      vatRate: l.vatRate,
      base: row.base.plus(l.lineSubtotal),
      vatAmount: row.vatAmount.plus(l.vatAmount),
      tevkifatAmount: row.tevkifatAmount.plus(l.tevkifatAmount),
    });
  }

  return {
    lines,
    subtotal,
    discountTotal,
    netSubtotal,
    vatTotal,
    tevkifatTotal,
    sellerVatTotal: vatTotal.minus(tevkifatTotal),
    stopajRate,
    stopajTotal,
    grandTotal,
    payableTotal: grandTotal.minus(tevkifatTotal).minus(stopajTotal),
    vatBreakdown: [...byRate.values()].sort((a, b) => a.vatRate - b.vatRate),
  };
}

/** Gider fişi gibi tek satırlık belgeler için kısayol: net tutar + KDV + stopaj. */
export function calculateExpense(input: { netAmount: Decimal.Value; vatRate: Decimal.Value; stopajRate?: Decimal.Value | null }) {
  const totals = calculateInvoice({
    lines: [{ quantity: 1, unitPrice: input.netAmount, vatRate: input.vatRate }],
    stopajRate: input.stopajRate,
  });
  return {
    netAmount: totals.netSubtotal,
    vatAmount: totals.vatTotal,
    stopajAmount: totals.stopajTotal,
    totalAmount: totals.grandTotal,
    payableAmount: totals.payableTotal,
  };
}
