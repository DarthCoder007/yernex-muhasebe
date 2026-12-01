import { formatMoney, formatRate } from "@/lib/money";
import { INVOICE_DOC_TITLE, formatDateTr } from "@/lib/labels";
import { amountToWordsTr } from "@/lib/num-to-words-tr";
import { TEVKIFAT_CODES, UNIT_CODES, VAT_EXEMPTION_CODES } from "@/services/tax-engine";
import type { InvoiceDetail } from "@/services/invoice.service";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand";

const unitLabel = (code: string) => UNIT_CODES.find((u) => u.code === code)?.label ?? code;

type Party = {
  name: string;
  taxIdType: string | null;
  taxNumber: string | null;
  taxOffice: string | null;
  address: string | null;
  district: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
};

/**
 * Faturanın baskıya uygun önizlemesi (A4). Yasal e-Belge değildir: e-Fatura / e-Arşiv
 * GİB'e özel entegratör üzerinden UBL-TR olarak iletilmelidir.
 */
export function InvoiceDocument({ invoice: inv }: { invoice: InvoiceDetail }) {
  const isSale = inv.direction === "SATIS";
  const company: Party = { ...inv.company, taxIdType: inv.company.taxIdType };
  const seller = isSale ? company : inv.contact;
  const buyer = isSale ? inv.contact : company;
  const cur = inv.currency;
  const hasDiscount = inv.items.some((i) => Number(i.discountRate) > 0);
  const tevkifatCodes = [...new Set(inv.items.map((i) => i.tevkifatCode).filter(Boolean))] as string[];
  const exemptionCodes = [...new Set(inv.items.map((i) => i.vatExemptionCode).filter(Boolean))] as string[];

  return (
    <article className="invoice-doc mx-auto w-full max-w-[210mm] bg-white p-10 text-[12px] leading-relaxed text-neutral-900 shadow-sm ring-1 ring-black/5 print:max-w-none print:p-0 print:shadow-none print:ring-0">
      {inv.status === "IPTAL" && (
        <div className="mb-4 rounded border-2 border-rose-600 py-1 text-center text-sm font-bold tracking-widest text-rose-600">İPTAL EDİLMİŞTİR</div>
      )}
      {inv.status === "TASLAK" && (
        <div className="mb-4 rounded border border-dashed border-neutral-400 py-1 text-center text-xs font-semibold tracking-widest text-neutral-500">
          TASLAK — ONAYLANMAMIŞ BELGE
        </div>
      )}

      <header className="grid grid-cols-[1fr_auto] gap-8 border-b border-neutral-300 pb-5">
        <PartyBlock party={seller} title={isSale ? undefined : "SATICI"} large />
        <div className="text-right">
          <p className="text-lg font-bold tracking-wide">{INVOICE_DOC_TITLE[inv.type]}</p>
          <dl className="mt-2 grid grid-cols-[auto_auto] justify-end gap-x-3 gap-y-0.5 text-[11px]">
            <dt className="text-neutral-500">Fatura No</dt>
            <dd className="font-mono font-semibold">{inv.invoiceNumber ?? "—"}</dd>
            <dt className="text-neutral-500">Fatura Tarihi</dt>
            <dd>{formatDateTr(inv.issueDate)}</dd>
            {inv.dueDate && (
              <>
                <dt className="text-neutral-500">Vade Tarihi</dt>
                <dd>{formatDateTr(inv.dueDate)}</dd>
              </>
            )}
            <dt className="text-neutral-500">Senaryo</dt>
            <dd>{inv.type === "E_FATURA" ? "TEMELFATURA" : inv.type === "IHRACAT" ? "IHRACAT" : inv.type === "PROFORMA" ? "PROFORMA" : "EARSIVFATURA"}</dd>
            <dt className="text-neutral-500">Fatura Tipi</dt>
            <dd>{inv.tevkifatTotal !== "0.00" ? "TEVKIFAT" : exemptionCodes.length ? "ISTISNA" : "SATIS"}</dd>
            {cur !== "TRY" && (
              <>
                <dt className="text-neutral-500">Döviz Kuru</dt>
                <dd className="tabular-nums">1 {cur} = {formatRate(inv.exchangeRate)} TL</dd>
              </>
            )}
          </dl>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-8 border-b border-neutral-300 py-5">
        <PartyBlock party={buyer} title={isSale ? "SAYIN" : "ALICI"} />
        {inv.ettn && (
          <div className="self-end text-right text-[11px]">
            <span className="text-neutral-500">ETTN: </span>
            <span className="font-mono">{inv.ettn}</span>
          </div>
        )}
      </section>

      <table className="mt-5 w-full border-collapse text-[11px]">
        <thead>
          <tr className="border-y border-neutral-400 bg-neutral-100 text-left">
            <th className="w-8 px-2 py-1.5">#</th>
            <th className="px-2 py-1.5">Mal / Hizmet</th>
            <th className="px-2 py-1.5 text-right">Miktar</th>
            <th className="px-2 py-1.5 text-right">Birim Fiyat</th>
            {hasDiscount && <th className="px-2 py-1.5 text-right">İskonto</th>}
            <th className="px-2 py-1.5 text-right">KDV</th>
            <th className="px-2 py-1.5 text-right">KDV Tutarı</th>
            <th className="px-2 py-1.5 text-right">Mal/Hizmet Tutarı</th>
          </tr>
        </thead>
        <tbody>
          {inv.items.map((it, idx) => (
            <tr key={it.id} className="border-b border-neutral-200 align-top">
              <td className="px-2 py-1.5 text-neutral-500">{idx + 1}</td>
              <td className="px-2 py-1.5">
                <div className="font-medium">{it.name}</div>
                {it.description && <div className="text-neutral-500">{it.description}</div>}
                {it.tevkifatCode && (
                  <div className="text-neutral-500">
                    Tevkifat {it.tevkifatCode} ({formatRatio(it.tevkifatRate)}): {formatMoney(it.tevkifatAmount, cur)}
                  </div>
                )}
                {it.vatExemptionCode && <div className="text-neutral-500">KDV istisna kodu: {it.vatExemptionCode}</div>}
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                {Number(it.quantity).toLocaleString("tr-TR", { maximumFractionDigits: 4 })} {unitLabel(it.unit)}
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(it.unitPrice, cur)}</td>
              {hasDiscount && (
                <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                  {Number(it.discountRate) > 0 ? (
                    <>
                      %{Number(it.discountRate).toLocaleString("tr-TR")}
                      <div className="text-neutral-500">{formatMoney(it.discountAmount, cur)}</div>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              )}
              <td className="px-2 py-1.5 text-right tabular-nums">%{it.vatRate}</td>
              <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(it.vatAmount, cur)}</td>
              <td className="px-2 py-1.5 text-right font-medium tabular-nums whitespace-nowrap">{formatMoney(it.lineSubtotal, cur)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="mt-5 grid grid-cols-[1fr_18rem] gap-8 break-inside-avoid">
        <div className="space-y-3 text-[11px]">
          <p>
            <span className="font-semibold">Yalnız: </span>
            {amountToWordsTr(inv.payableTotal, cur)}
          </p>
          {tevkifatCodes.length > 0 && (
            <div>
              <p className="font-semibold">Tevkifat</p>
              {tevkifatCodes.map((c) => (
                <p key={c} className="text-neutral-600">
                  {c} — {TEVKIFAT_CODES.find((t) => t.code === c)?.label}
                </p>
              ))}
            </div>
          )}
          {exemptionCodes.length > 0 && (
            <div>
              <p className="font-semibold">KDV İstisnası</p>
              {exemptionCodes.map((c) => (
                <p key={c} className="text-neutral-600">
                  {c} — {VAT_EXEMPTION_CODES.find((t) => t.code === c)?.label}
                </p>
              ))}
            </div>
          )}
          {inv.notes && (
            <div>
              <p className="font-semibold">Not</p>
              <p className="whitespace-pre-line text-neutral-600">{inv.notes}</p>
            </div>
          )}
        </div>

        <table className="w-full text-[11px]">
          <tbody className="[&_td]:py-0.5">
            <TotalRow label="Mal/Hizmet Toplam Tutarı" value={formatMoney(inv.subtotal, cur)} />
            {inv.discountTotal !== "0.00" && <TotalRow label="Toplam İskonto" value={formatMoney(inv.discountTotal, cur)} />}
            {inv.vatBreakdown.map((b) => (
              <TotalRow key={b.vatRate} label={`Hesaplanan KDV (%${b.vatRate})`} value={formatMoney(b.vatAmount, cur)} />
            ))}
            {inv.tevkifatTotal !== "0.00" && (
              <TotalRow label="Tevkifata Tabi İşlem Üzerinden Hes. KDV" value={`−${formatMoney(inv.tevkifatTotal, cur)}`} />
            )}
            <TotalRow strong label="Vergiler Dahil Toplam Tutar" value={formatMoney(inv.grandTotal, cur)} />
            {inv.stopajTotal !== "0.00" && (
              <TotalRow label={`Stopaj (%${Number(inv.stopajRate).toLocaleString("tr-TR")})`} value={`−${formatMoney(inv.stopajTotal, cur)}`} />
            )}
            <TotalRow strong label="Ödenecek Tutar" value={formatMoney(inv.payableTotal, cur)} highlight />
            {cur !== "TRY" && <TotalRow label="TL Karşılığı (Genel Toplam)" value={formatMoney(inv.grandTotalTry)} />}
          </tbody>
        </table>
      </section>

      <footer className="mt-10 flex items-end justify-between gap-6 border-t border-neutral-200 pt-3 text-[10px] text-neutral-500">
        <p className="max-w-[70%]">
          Bu çıktı bilgilendirme amaçlı önizlemedir; yasal e-Fatura / e-Arşiv belgesi değildir. Resmî belge GİB veya özel
          entegratör üzerinden düzenlenir.
        </p>
        <p className="flex shrink-0 items-center gap-1.5 text-neutral-400 [print-color-adjust:exact]">
          <span>Hazırlayan</span>
          <BrandLogo size="sm" className="text-neutral-700" />
        </p>
      </footer>
    </article>
  );
}

function formatRatio(rate: string) {
  const tenths = Math.round(Number(rate) * 10);
  return `${tenths}/10`;
}

function PartyBlock({ party, title, large }: { party: Party; title?: string; large?: boolean }) {
  const place = [party.district, party.city].filter(Boolean).join(" / ");
  return (
    <div className="space-y-0.5 text-[11px]">
      {title && <p className="text-[10px] font-semibold tracking-wider text-neutral-500">{title}</p>}
      <p className={cn("font-semibold", large ? "text-base" : "text-sm")}>{party.name}</p>
      {party.address && <p>{party.address}</p>}
      {place && <p>{place}</p>}
      {(party.taxOffice || party.taxNumber) && (
        <p>
          {party.taxOffice && <>{party.taxOffice} V.D. · </>}
          {party.taxIdType ?? "VKN"}: <span className="font-mono">{party.taxNumber ?? "—"}</span>
        </p>
      )}
      {(party.email || party.phone) && <p className="text-neutral-600">{[party.phone, party.email].filter(Boolean).join(" · ")}</p>}
    </div>
  );
}

function TotalRow({ label, value, strong, highlight }: { label: string; value: string; strong?: boolean; highlight?: boolean }) {
  return (
    <tr className={cn(strong && "border-t border-neutral-300 font-semibold", highlight && "bg-neutral-100")}>
      <td className="px-2 text-right text-neutral-600">{label}</td>
      <td className="px-2 text-right tabular-nums whitespace-nowrap">{value}</td>
    </tr>
  );
}
