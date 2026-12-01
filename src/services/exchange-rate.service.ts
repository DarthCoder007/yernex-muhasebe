/**
 * TCMB gösterge niteliğindeki döviz kurları.
 * Kaynak: https://www.tcmb.gov.tr/kurlar/today.xml (günde bir kez, ~15:30'da yayımlanır).
 * Kurlar string olarak taşınır — float'a çevrilmez.
 */

import { cacheLife } from "next/cache";

export type FxCode = "USD" | "EUR";

export type FxRates = {
  date: string; // YYYY-MM-DD
  source: "TCMB" | "ORNEK";
  rates: Record<FxCode, { buying: string; selling: string }>;
};

const TCMB_URL = "https://www.tcmb.gov.tr/kurlar/today.xml";

// TCMB'ye ulaşılamadığında arayüzün boş kalmaması için örnek veri.
const SAMPLE: FxRates = {
  date: new Date().toISOString().slice(0, 10),
  source: "ORNEK",
  rates: {
    USD: { buying: "42.0000", selling: "42.0757" },
    EUR: { buying: "48.5000", selling: "48.5874" },
  },
};

function pick(xml: string, code: FxCode) {
  const block = xml.match(new RegExp(`<Currency[^>]*Kod="${code}"[^>]*>([\\s\\S]*?)</Currency>`))?.[1];
  const buying = block?.match(/<ForexBuying>([\d.]+)<\/ForexBuying>/)?.[1];
  const selling = block?.match(/<ForexSelling>([\d.]+)<\/ForexSelling>/)?.[1];
  return buying && selling ? { buying, selling } : null;
}

export async function getTcmbRates(): Promise<FxRates> {
  "use cache";
  cacheLife("hours"); // TCMB günde bir kez yayımlar; saatlik yenileme yeterli.
  try {
    const res = await fetch(TCMB_URL, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return SAMPLE;
    const xml = await res.text();

    const usd = pick(xml, "USD");
    const eur = pick(xml, "EUR");
    if (!usd || !eur) return SAMPLE;

    // Tarih="01.12.2026" → 2026-12-01
    const m = xml.match(/Tarih="(\d{2})\.(\d{2})\.(\d{4})"/);
    const date = m ? `${m[3]}-${m[2]}-${m[1]}` : SAMPLE.date;

    return { date, source: "TCMB", rates: { USD: usd, EUR: eur } };
  } catch {
    return SAMPLE;
  }
}
