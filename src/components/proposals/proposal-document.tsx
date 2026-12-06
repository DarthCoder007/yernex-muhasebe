import { formatMoney, formatRate } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { amountToWordsTr } from "@/lib/num-to-words-tr";
import { UNIT_CODES } from "@/services/tax-engine";
import type { ProposalDetail } from "@/services/proposal.service";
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

/** Teklifin baskıya uygun A4 önizlemesi (müşteriye PDF olarak gönderilebilir). */
export function ProposalDocument({ proposal: p }: { proposal: ProposalDetail }) {
  const cur = p.currency;
  const company: Party = p.company;
  const hasDiscount = p.items.some((i) => Number(i.discountRate) > 0);

  return (
    <article className="invoice-doc mx-auto w-full max-w-[210mm] bg-white p-10 text-[12px] leading-relaxed text-neutral-900 shadow-sm ring-1 ring-black/5 print:max-w-none print:p-0 print:shadow-none print:ring-0">
      {(p.status === "REJECTED" || p.status === "EXPIRED") && (
        <div className="mb-4 rounded border border-dashed border-neutral-400 py-1 text-center text-xs font-semibold tracking-widest text-neutral-500">
          {p.status === "REJECTED" ? "REDDEDİLMİŞ TEKLİF" : "GEÇERLİLİK SÜRESİ DOLMUŞ TEKLİF"}
        </div>
      )}

      <header className="grid grid-cols-[1fr_auto] gap-8 border-b border-neutral-300 pb-5">
        <PartyBlock party={company} large />
        <div className="text-right">
          <p className="text-lg font-bold tracking-wide">FİYAT TEKLİFİ</p>
          <dl className="mt-2 grid grid-cols-[auto_auto] justify-end gap-x-3 gap-y-0.5 text-[11px]">
            <dt className="text-neutral-500">Teklif No</dt>
            <dd className="font-mono font-semibold">{p.proposalNo}</dd>
            <dt className="text-neutral-500">Teklif Tarihi</dt>
            <dd>{formatDateTr(p.issueDate)}</dd>
            <dt className="text-neutral-500">Geçerlilik</dt>
            <dd>{formatDateTr(p.validUntil)}</dd>
            {cur !== "TRY" && (
              <>
                <dt className="text-neutral-500">Döviz Kuru</dt>
                <dd className="tabular-nums">
                  1 {cur} = {formatRate(p.exchangeRate)} TL
                </dd>
              </>
            )}
          </dl>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-8 border-b border-neutral-300 py-5">
        <PartyBlock party={p.customer} title="SAYIN" />
        <div className="self-end text-right">
          <p className="text-[10px] font-semibold tracking-wider text-neutral-500">KONU</p>
          <p className="text-sm font-semibold">{p.title}</p>
        </div>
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
            <th className="px-2 py-1.5 text-right">Tutar</th>
          </tr>
        </thead>
        <tbody>
          {p.items.map((it, idx) => (
            <tr key={it.id} className="border-b border-neutral-200 align-top">
              <td className="px-2 py-1.5 text-neutral-500">{idx + 1}</td>
              <td className="px-2 py-1.5">
                <div className="font-medium">{it.name}</div>
                {it.description && <div className="text-neutral-500">{it.description}</div>}
              </td>
              <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums">
                {Number(it.quantity).toLocaleString("tr-TR", { maximumFractionDigits: 4 })} {unitLabel(it.unit)}
              </td>
              <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums">{formatMoney(it.unitPrice, cur)}</td>
              {hasDiscount && (
                <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums">
                  {Number(it.discountRate) > 0 ? `%${Number(it.discountRate).toLocaleString("tr-TR")}` : "—"}
                </td>
              )}
              <td className="px-2 py-1.5 text-right tabular-nums">%{it.vatRate}</td>
              <td className="px-2 py-1.5 text-right font-medium whitespace-nowrap tabular-nums">{formatMoney(it.lineSubtotal, cur)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="mt-5 grid grid-cols-[1fr_18rem] gap-8 break-inside-avoid">
        <div className="space-y-3 text-[11px]">
          <p>
            <span className="font-semibold">Yalnız: </span>
            {amountToWordsTr(p.grandTotal, cur)}
          </p>
          {p.notes && (
            <div>
              <p className="font-semibold">Notlar ve koşullar</p>
              <p className="whitespace-pre-line text-neutral-600">{p.notes}</p>
            </div>
          )}
          <p className="text-neutral-600">Bu teklif {formatDateTr(p.validUntil)} tarihine kadar geçerlidir. Fiyatlara KDV ayrıca gösterilmiştir.</p>
        </div>
        <table className="w-full text-[11px]">
          <tbody className="[&_td]:py-0.5">
            <TotalRow label="Ara Toplam (KDV hariç)" value={formatMoney(p.subtotal, cur)} />
            {p.discountTotal !== "0.00" && <TotalRow label="Uygulanan İskonto" value={formatMoney(p.discountTotal, cur)} />}
            {p.vatBreakdown.map((b) => (
              <TotalRow key={b.vatRate} label={`KDV (%${b.vatRate})`} value={formatMoney(b.vatAmount, cur)} />
            ))}
            <TotalRow strong highlight label="Genel Toplam" value={formatMoney(p.grandTotal, cur)} />
            {cur !== "TRY" && <TotalRow label="TL Karşılığı" value={formatMoney(p.grandTotalTry)} />}
          </tbody>
        </table>
      </section>

      <section className="mt-12 grid grid-cols-2 gap-8 text-[11px] break-inside-avoid">
        <div>
          <p className="font-semibold">Teklif veren</p>
          <p className="text-neutral-600">{company.name}</p>
          <div className="mt-8 border-t border-neutral-300 pt-1 text-neutral-500">Kaşe / İmza</div>
        </div>
        <div>
          <p className="font-semibold">Onaylayan (müşteri)</p>
          <p className="text-neutral-600">{p.customer.name}</p>
          <div className="mt-8 border-t border-neutral-300 pt-1 text-neutral-500">Ad Soyad / Tarih / İmza</div>
        </div>
      </section>

      <footer className="mt-10 flex items-end justify-between gap-6 border-t border-neutral-200 pt-3 text-[10px] text-neutral-500">
        <p className="max-w-[70%]">Bu belge fiyat teklifidir; fatura veya ödeme belgesi yerine geçmez.</p>
        <p className="flex shrink-0 items-center gap-1.5 text-neutral-400 [print-color-adjust:exact]">
          <span>Hazırlayan</span>
          <BrandLogo size="sm" className="text-neutral-700" />
        </p>
      </footer>
    </article>
  );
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
      <td className="px-2 text-right whitespace-nowrap tabular-nums">{value}</td>
    </tr>
  );
}
