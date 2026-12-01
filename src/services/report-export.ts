/**
 * Mali müşavir raporu dışa aktarımı: çok sayfalı Excel (.xlsx) ve CSV.
 * Sütun tanımları iki biçim için ortaktır.
 *
 * CSV: Türkçe Excel'in doğrudan açabilmesi için UTF-8 BOM, `;` ayırıcı, ondalık virgül, CRLF.
 */
import ExcelJS from "exceljs";
import { Decimal } from "@/lib/money";
import type { PurchaseRow, ReportSummary, SalesRow } from "@/lib/report-calc";
import type { ExportSheet } from "@/lib/validations/report";
import type { AccountantReport } from "./report.service";

type Kind = "text" | "date" | "money" | "rate";
type Column<R> = { header: string; kind: Kind; width: number; value: (r: R) => string | null; total?: boolean };

const yesNo = (b: boolean) => (b ? "Evet" : "Hayır");

export const SALES_COLUMNS: Column<SalesRow>[] = [
  { header: "Fatura No", kind: "text", width: 19, value: (r) => r.invoiceNumber },
  { header: "ETTN", kind: "text", width: 38, value: (r) => r.ettn },
  { header: "Tarih", kind: "date", width: 11, value: (r) => r.issueDate },
  { header: "Tip", kind: "text", width: 10, value: (r) => r.type },
  { header: "Cari Unvan", kind: "text", width: 32, value: (r) => r.contactName },
  { header: "VKN/TCKN", kind: "text", width: 13, value: (r) => r.taxNumber },
  { header: "Para Birimi", kind: "text", width: 8, value: (r) => r.currency },
  { header: "Kur", kind: "rate", width: 10, value: (r) => r.exchangeRate },
  { header: "Matrah", kind: "money", width: 14, value: (r) => r.net },
  { header: "KDV Oranı", kind: "text", width: 10, value: (r) => r.vatRates },
  { header: "Hesaplanan KDV", kind: "money", width: 14, value: (r) => r.vat },
  { header: "Tevkifat", kind: "money", width: 12, value: (r) => r.tevkifat },
  { header: "Stopaj", kind: "money", width: 12, value: (r) => r.stopaj },
  { header: "Genel Toplam", kind: "money", width: 14, value: (r) => r.grandTotal },
  { header: "Matrah (TL)", kind: "money", width: 14, value: (r) => r.netTry, total: true },
  { header: "KDV (TL)", kind: "money", width: 14, value: (r) => r.vatTry, total: true },
  { header: "Tevkifat (TL)", kind: "money", width: 13, value: (r) => r.tevkifatTry, total: true },
  { header: "Stopaj (TL)", kind: "money", width: 13, value: (r) => r.stopajTry, total: true },
  { header: "TL Karşılığı", kind: "money", width: 15, value: (r) => r.grandTotalTry, total: true },
];

export const PURCHASE_COLUMNS: Column<PurchaseRow>[] = [
  { header: "Belge Tarihi", kind: "date", width: 11, value: (r) => r.date },
  { header: "Tür", kind: "text", width: 12, value: (r) => (r.kind === "ALIS_FATURASI" ? "Alış Faturası" : "Gider") },
  { header: "Belge No", kind: "text", width: 19, value: (r) => r.documentNumber },
  { header: "Kategori", kind: "text", width: 26, value: (r) => r.category },
  { header: "Cari / Açıklama", kind: "text", width: 34, value: (r) => [r.contactName, r.description].filter(Boolean).join(" — ") || null },
  { header: "VKN/TCKN", kind: "text", width: 13, value: (r) => r.taxNumber },
  { header: "Para Birimi", kind: "text", width: 8, value: (r) => r.currency },
  { header: "Kur", kind: "rate", width: 10, value: (r) => r.exchangeRate },
  { header: "Net Tutar", kind: "money", width: 14, value: (r) => r.net },
  { header: "KDV Oranı", kind: "text", width: 10, value: (r) => r.vatRates },
  { header: "KDV", kind: "money", width: 12, value: (r) => r.vat },
  { header: "Stopaj", kind: "money", width: 12, value: (r) => r.stopaj },
  { header: "Toplam", kind: "money", width: 14, value: (r) => r.total },
  { header: "KKEG", kind: "text", width: 7, value: (r) => yesNo(r.isKkeg) },
  { header: "Net (TL)", kind: "money", width: 14, value: (r) => r.netTry, total: true },
  { header: "İndirilecek KDV (TL)", kind: "money", width: 16, value: (r) => r.deductibleVatTry, total: true },
  { header: "Tevkifat (TL)", kind: "money", width: 13, value: (r) => r.tevkifatTry, total: true },
  { header: "Stopaj (TL)", kind: "money", width: 13, value: (r) => r.stopajTry, total: true },
  { header: "Toplam (TL)", kind: "money", width: 15, value: (r) => r.totalTry, total: true },
];

/** Vergi icmali: [Bölüm, Kalem, Tutar (TL)] satırları. Bölüm başlıkları tutarsızdır. */
export function summaryRows(s: ReportSummary): [string, string, string | null][] {
  const rows: [string, string, string | null][] = [];
  const sec = (title: string) => rows.push([title, "", null]);
  sec("HESAPLANAN KDV (Satışlar)");
  for (const r of s.sales.byRate) {
    rows.push(["", `%${r.rate} matrah`, r.baseTry]);
    rows.push(["", `%${r.rate} hesaplanan KDV`, r.vatTry]);
  }
  rows.push(["", "Toplam hesaplanan KDV", s.sales.outputVatTry]);
  rows.push(["", "Alıcıya tevkif ettirilen KDV (−)", s.sales.tevkifatTry]);
  rows.push(["", "Satıcıya kalan hesaplanan KDV", s.sales.sellerVatTry]);
  sec("İNDİRİLECEK KDV (Alışlar & Giderler)");
  for (const r of s.purchases.byRate) rows.push(["", `%${r.rate} indirilecek KDV (matrah ${r.baseTry})`, r.deductibleVatTry]);
  rows.push(["", "Alış faturaları KDV", s.purchases.inputVatInvoicesTry]);
  rows.push(["", "Giderler KDV (KKEG hariç)", s.purchases.inputVatExpensesTry]);
  rows.push(["", "Toplam indirilecek KDV", s.purchases.deductibleVatTry]);
  rows.push(["", "İndirilemeyen KDV (KKEG)", s.purchases.nonDeductibleVatTry]);
  sec("KDV SONUCU");
  rows.push(["", s.vat.kind === "ODENECEK" ? "Ödenecek KDV (1 No'lu)" : "Sonraki döneme devreden KDV", s.vat.amount]);
  rows.push(["", "Sorumlu sıfatıyla ödenecek KDV — alış tevkifatı (2 No'lu)", s.purchases.tevkifatTry]);
  sec("STOPAJ");
  rows.push(["", "Satışlarda müşterilerce kesilen stopaj (mahsup edilecek)", s.sales.stopajTry]);
  rows.push(["", "Alış ve giderlerde kesilen stopaj (muhtasar)", s.purchases.stopajTry]);
  sec("KKEG İCMALİ");
  for (const c of s.kkeg.byCategory) rows.push(["", `${c.category} (${c.count} kayıt)`, c.totalTry]);
  rows.push(["", "Toplam KKEG (KDV dahil)", s.kkeg.totalTry]);
  sec("DÖNEM TOPLAMLARI");
  rows.push(["", `Satış matrahı (${s.sales.count} fatura)`, s.sales.netTry]);
  rows.push(["", `Alış & gider matrahı (${s.purchases.invoiceCount} fatura, ${s.purchases.expenseCount} gider)`, s.purchases.netTry]);
  return rows;
}

// -----------------------------------------------------------------------------
// CSV
// -----------------------------------------------------------------------------

/** "1234.5" → "1234,50" (binlik ayırıcı yok — Excel sayı olarak tanır) */
function csvNumber(v: string, kind: Kind) {
  const d = new Decimal(v);
  return (kind === "money" ? d.toFixed(2) : d.toFixed()).replace(".", ",");
}
function csvDate(v: string) {
  const [y, m, d] = v.split("-");
  return `${d}.${m}.${y}`;
}
function csvCell(v: string | null) {
  if (v === null || v === "") return "";
  // CSV/formül enjeksiyonuna karşı: =, +, -, @ ile başlayan metinleri tırnakla etkisizleştir.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function toCsv<R>(cols: Column<R>[], rows: R[]) {
  const lines = [cols.map((c) => csvCell(c.header)).join(";")];
  for (const r of rows) {
    lines.push(
      cols
        .map((c) => {
          const v = c.value(r);
          if (v === null) return "";
          if (c.kind === "money" || c.kind === "rate") return csvNumber(v, c.kind);
          if (c.kind === "date") return csvDate(v);
          return csvCell(v);
        })
        .join(";"),
    );
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}

export function buildCsv(report: AccountantReport, sheet: ExportSheet): string {
  if (sheet === "satislar") return toCsv(SALES_COLUMNS, report.sales);
  if (sheet === "alislar") return toCsv(PURCHASE_COLUMNS, report.purchases);
  const cols: Column<[string, string, string | null]>[] = [
    { header: "Bölüm", kind: "text", width: 0, value: (r) => r[0] || null },
    { header: "Kalem", kind: "text", width: 0, value: (r) => r[1] || null },
    { header: "Tutar (TL)", kind: "money", width: 0, value: (r) => r[2] },
  ];
  return toCsv(cols, summaryRows(report.summary));
}

// -----------------------------------------------------------------------------
// XLSX
// -----------------------------------------------------------------------------

const MONEY_FMT = "#,##0.00";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDEFF3" } };

function cellValue(kind: Kind, v: string | null): ExcelJS.CellValue {
  if (v === null || v === "") return null;
  if (kind === "money" || kind === "rate") return Number(v); // ≤ 15 anlamlı hane: double ile kayıpsız
  if (kind === "date") return new Date(`${v}T00:00:00Z`);
  return v;
}

function addTableSheet<R>(wb: ExcelJS.Workbook, name: string, title: string, cols: Column<R>[], rows: R[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 3 }] });
  ws.columns = cols.map((c) => ({ width: c.width }));
  ws.getCell(1, 1).value = title;
  ws.getCell(1, 1).font = { bold: true, size: 12 };

  const header = ws.getRow(3);
  cols.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: "middle", horizontal: c.kind === "money" || c.kind === "rate" ? "right" : "left", wrapText: true };
    cell.border = { bottom: { style: "thin", color: { argb: "FF9CA3AF" } } };
  });
  header.height = 30;

  rows.forEach((r, ri) => {
    const row = ws.getRow(4 + ri);
    cols.forEach((c, ci) => {
      const cell = row.getCell(ci + 1);
      cell.value = cellValue(c.kind, c.value(r));
      if (c.kind === "money") cell.numFmt = MONEY_FMT;
      if (c.kind === "rate") cell.numFmt = "0.0000##";
      if (c.kind === "date") cell.numFmt = "dd.mm.yyyy";
    });
  });

  if (rows.length > 0) {
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: cols.length } };
    const totalRow = ws.getRow(4 + rows.length);
    totalRow.getCell(1).value = "TOPLAM";
    totalRow.font = { bold: true };
    cols.forEach((c, ci) => {
      if (!c.total) return;
      const col = ws.getColumn(ci + 1).letter;
      const total = rows.reduce((a, r) => a.plus(c.value(r) ?? 0), new Decimal(0));
      const cell = totalRow.getCell(ci + 1);
      // Formül + önceden hesaplanmış sonuç: dosya formülleri yeniden hesaplamayan görüntüleyicilerde de doğru görünür.
      cell.value = { formula: `SUM(${col}4:${col}${3 + rows.length})`, result: total.toNumber() };
      cell.numFmt = MONEY_FMT;
      cell.border = { top: { style: "thin" } };
    });
  } else {
    ws.getCell(4, 1).value = "Bu dönemde kayıt yok.";
  }
  return ws;
}

export async function buildXlsx(report: AccountantReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ön Muhasebe";
  wb.created = new Date(report.generatedAt);
  const p = `${report.period.from.split("-").reverse().join(".")} – ${report.period.to.split("-").reverse().join(".")}`;
  const who = `${report.company.name} (${report.company.taxIdType} ${report.company.taxNumber})`;

  addTableSheet(wb, "Satış Faturaları", `Satış Faturaları · ${who} · ${p}`, SALES_COLUMNS, report.sales);
  addTableSheet(wb, "Alış ve Giderler", `Alış Faturaları ve Giderler · ${who} · ${p}`, PURCHASE_COLUMNS, report.purchases);

  const ws = wb.addWorksheet("Vergi İcmali");
  ws.columns = [{ width: 38 }, { width: 62 }, { width: 18 }];
  ws.getCell("A1").value = `Vergi İcmali · ${who} · ${p}`;
  ws.getCell("A1").font = { bold: true, size: 12 };
  ws.getCell("A2").value = "Tutarlar TL karşılığıdır (belge kuru). Bilgilendirme amaçlıdır; beyanname öncesi mali müşavir kontrolü gerekir.";
  ws.getCell("A2").font = { italic: true, color: { argb: "FF6B7280" } };
  summaryRows(report.summary).forEach(([section, label, amount], i) => {
    const row = ws.getRow(4 + i);
    if (section) {
      row.getCell(1).value = section;
      row.font = { bold: true };
      row.getCell(1).fill = HEADER_FILL;
      row.getCell(2).fill = HEADER_FILL;
      row.getCell(3).fill = HEADER_FILL;
      return;
    }
    row.getCell(2).value = label;
    row.getCell(3).value = amount === null ? null : Number(amount);
    row.getCell(3).numFmt = MONEY_FMT;
    if (/^(Toplam|Ödenecek|Sonraki|Satıcıya)/.test(label)) row.font = { bold: true };
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** İndirme dosya adı: ASCII güvenli + RFC 5987 UTF-8 adı. */
export function exportFileName(report: AccountantReport, ext: string, sheet?: ExportSheet) {
  const base = `mali-musavir_${report.period.from}_${report.period.to}${sheet ? `_${sheet}` : ""}.${ext}`;
  const ascii = base.replace(/[^\w.-]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(base)}`;
}
