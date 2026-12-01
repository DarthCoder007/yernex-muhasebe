/**
 * Türkiye şirket türleri — tek kaynak (istemci + sunucu).
 * Mevzuata göre zorunlu kimlik alanları, beyan türleri ve arayüz etiketleri.
 */
export const COMPANY_TYPE_VALUES = ["SAHIS", "LIMITED", "ANONIM", "ORTAKLIK"] as const;
export type CompanyTypeValue = (typeof COMPANY_TYPE_VALUES)[number];

/** Eski API değerleri (v1) — mevcut istemciler kırılmasın diye kabul edilir. */
export const LEGACY_COMPANY_TYPE: Record<string, CompanyTypeValue> = { LTD: "LIMITED", AS: "ANONIM" };

export type CompanyTypeMeta = {
  value: CompanyTypeValue;
  label: string;
  short: string;
  description: string;
  /** Şirketin kendi vergi kimliği: SAHIS → TCKN (11), diğerleri → VKN (10) */
  taxId: "TCKN" | "VKN";
  /** MERSİS No + Ticaret Sicil No zorunlu mu */
  requiresRegistry: boolean;
  /** Ortak listesi (pay oranlarıyla, toplam %100) zorunlu mu */
  requiresPartners: boolean;
  /** Yönetim kurulu tanımlanabilir mi (A.Ş.) */
  hasBoard: boolean;
  /** Yıllık beyan: gelir vergisi (Mart) veya kurumlar vergisi (Nisan) */
  annualTax: "GELIR" | "KURUMLAR";
};

export const COMPANY_TYPE_META: Record<CompanyTypeValue, CompanyTypeMeta> = {
  SAHIS: {
    value: "SAHIS",
    label: "Şahıs Şirketi (Bireysel İşletme)",
    short: "Şahıs",
    description: "Tek kişilik işletme; işletme sahibinin TCKN'si ile vergilendirilir.",
    taxId: "TCKN",
    requiresRegistry: false,
    requiresPartners: false,
    hasBoard: false,
    annualTax: "GELIR",
  },
  LIMITED: {
    value: "LIMITED",
    label: "Limited Şirket (Ltd. Şti.)",
    short: "Ltd.",
    description: "Sermaye şirketi; kurumlar vergisi mükellefi, MERSİS ve ticaret siciline kayıtlı.",
    taxId: "VKN",
    requiresRegistry: true,
    requiresPartners: false,
    hasBoard: false,
    annualTax: "KURUMLAR",
  },
  ANONIM: {
    value: "ANONIM",
    label: "Anonim Şirket (A.Ş.)",
    short: "A.Ş.",
    description: "Paylara bölünmüş sermayeli şirket; yönetim kurulu ve kurumlar vergisi.",
    taxId: "VKN",
    requiresRegistry: true,
    requiresPartners: false,
    hasBoard: true,
    annualTax: "KURUMLAR",
  },
  ORTAKLIK: {
    value: "ORTAKLIK",
    label: "Ortaklık (Adi / Kolektif / Komandit)",
    short: "Ortaklık",
    description: "Ortaklık VKN'si ile işlem yapar; kazanç ortaklara payları oranında dağıtılır ve her ortak gelir vergisi beyan eder.",
    taxId: "VKN",
    requiresRegistry: false,
    requiresPartners: true,
    hasBoard: false,
    annualTax: "GELIR",
  },
};

export const COMPANY_TYPES = COMPANY_TYPE_VALUES.map((v) => ({ value: v, label: COMPANY_TYPE_META[v].label }));

/** "LTD"/"AS" gibi eski değerleri yenisine çevirir; bilinmeyeni olduğu gibi bırakır (Zod reddeder). */
export function normalizeCompanyType(v: unknown): unknown {
  return typeof v === "string" && v in LEGACY_COMPANY_TYPE ? LEGACY_COMPANY_TYPE[v] : v;
}

/** Şirket türüne özel ek varsayılan gider kategorileri. */
export const TYPE_EXPENSE_CATEGORIES: Record<CompanyTypeValue, string[]> = {
  SAHIS: ["SGK / Bağ-Kur Primleri"],
  LIMITED: ["Huzur Hakkı"],
  ANONIM: ["Huzur Hakkı"],
  ORTAKLIK: ["SGK / Bağ-Kur Primleri"],
};
