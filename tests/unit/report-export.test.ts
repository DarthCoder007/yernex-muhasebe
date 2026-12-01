import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { summarizeReport, type PurchaseRow, type SalesRow } from "@/lib/report-calc";
import { buildCsv, buildXlsx, exportFileName } from "@/services/report-export";
import type { AccountantReport } from "@/services/report.service";

const sales: SalesRow[] = [
  {
    id: "s1", invoiceNumber: "FTR2026000000001", ettn: "0b6c6f0e-1111-4222-8333-444455556666", issueDate: "2026-11-05", type: "e-Fatura",
    contactName: 'Anadolu; "Gıda" A.Ş.', taxNumber: "1234567890", currency: "USD", exchangeRate: "42.5",
    net: "100.00", vat: "20.00", tevkifat: "0.00", stopaj: "0.00", grandTotal: "120.00", payableTotal: "120.00", vatRates: "%20",
    netTry: "4250.00", vatTry: "850.00", tevkifatTry: "0.00", stopajTry: "0.00", grandTotalTry: "5100.00",
    vatLines: [{ rate: 20, baseTry: "4250.00", vatTry: "850.00", tevkifatTry: "0.00" }],
  },
  {
    id: "s2", invoiceNumber: "FTR2026000000002", ettn: null, issueDate: "2026-11-20", type: "e-Arşiv",
    contactName: "=HYPERLINK(\"http://x\")", taxNumber: null, currency: "TRY", exchangeRate: "1",
    net: "1234567.89", vat: "246913.58", tevkifat: "0.00", stopaj: "0.00", grandTotal: "1481481.47", payableTotal: "1481481.47", vatRates: "%20",
    netTry: "1234567.89", vatTry: "246913.58", tevkifatTry: "0.00", stopajTry: "0.00", grandTotalTry: "1481481.47",
    vatLines: [{ rate: 20, baseTry: "1234567.89", vatTry: "246913.58", tevkifatTry: "0.00" }],
  },
];
const purchases: PurchaseRow[] = [
  {
    id: "p1", kind: "GIDER", date: "2026-11-10", documentNumber: "F-1", category: "Temsil & Ağırlama", contactName: null, taxNumber: null,
    description: "Müşteri yemeği", currency: "TRY", exchangeRate: "1", net: "1000.00", vat: "100.00", stopaj: "0.00", total: "1100.00",
    vatRates: "%10", isKkeg: true, netTry: "1000.00", vatTry: "100.00", deductibleVatTry: "0.00", tevkifatTry: "0.00", stopajTry: "0.00",
    totalTry: "1100.00", vatLines: [{ rate: 10, baseTry: "1000.00", vatTry: "100.00", tevkifatTry: "0.00" }],
  },
];
const report: AccountantReport = {
  period: { from: "2026-11-01", to: "2026-11-30" },
  company: { name: "Deneme Yazılım A.Ş.", taxIdType: "VKN", taxNumber: "1111111111", taxOffice: "Kadıköy" },
  sales,
  purchases,
  summary: summarizeReport(sales, purchases),
  generatedAt: "2026-12-01T10:00:00.000Z",
};

describe("CSV", () => {
  const csv = buildCsv(report, "satislar");
  const lines = csv.slice(1).trimEnd().split("\r\n");

  it("UTF-8 BOM + CRLF + noktalı virgül", () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(lines[0].startsWith("Fatura No;ETTN;Tarih;Tip;Cari Unvan;VKN/TCKN")).toBe(true);
    expect(lines).toHaveLength(3);
  });
  it("ondalık virgül, binlik ayırıcı yok, TR tarih", () => {
    const cols = lines[2].split(";");
    expect(cols).toContain("1234567,89");
    expect(cols[2]).toBe("20.11.2026");
  });
  it("; ve tırnak içeren metin kaçışlanır", () => {
    expect(lines[1]).toContain('"Anadolu; ""Gıda"" A.Ş."');
  });
  it("formül enjeksiyonu etkisizleştirilir", () => {
    expect(lines[2]).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
  it("alış/gider CSV'sinde KKEG Evet/Hayır", () => {
    const p = buildCsv(report, "alislar");
    expect(p).toContain(";Evet;");
    expect(p.split("\r\n")[0]).toContain("İndirilecek KDV (TL)");
  });
  it("icmal CSV'si ödenecek/devreden satırını içerir", () => {
    expect(buildCsv(report, "icmal")).toMatch(/Ödenecek KDV \(1 No'lu\);\d/);
  });
});

describe("XLSX (çok sayfalı)", () => {
  it("3 sayfa, sayısal hücreler, tarih hücresi ve toplam formülü", async () => {
    const buf = await buildXlsx(report);
    expect(buf.subarray(0, 2).toString()).toBe("PK"); // OOXML = zip
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Satış Faturaları", "Alış ve Giderler", "Vergi İcmali"]);

    const ws = wb.getWorksheet("Satış Faturaları")!;
    expect(ws.getRow(3).getCell(1).value).toBe("Fatura No");
    expect(ws.getRow(4).getCell(1).value).toBe("FTR2026000000001");
    expect(ws.getRow(4).getCell(3).value).toBeInstanceOf(Date);
    const tlCol = 19; // "TL Karşılığı"
    expect(ws.getRow(3).getCell(tlCol).value).toBe("TL Karşılığı");
    expect(ws.getRow(4).getCell(tlCol).value).toBe(5100);
    expect(ws.getRow(4).getCell(tlCol).numFmt).toBe("#,##0.00");
    const total = ws.getRow(6).getCell(tlCol).value as ExcelJS.CellFormulaValue;
    expect(total.formula).toBe("SUM(S4:S5)");
    expect(total.result).toBe(1486581.47);

    const p = wb.getWorksheet("Alış ve Giderler")!;
    expect(p.getRow(4).getCell(14).value).toBe("Evet");

    const icmal = wb.getWorksheet("Vergi İcmali")!;
    const labels: string[] = [];
    icmal.eachRow((row) => labels.push(String(row.getCell(2).value ?? "")));
    expect(labels).toContain("Toplam KKEG (KDV dahil)");
  });

  it("boş dönemde sayfalar yine oluşur", async () => {
    const empty = { ...report, sales: [], purchases: [], summary: summarizeReport([], []) };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildXlsx(empty)) as unknown as ArrayBuffer);
    expect(wb.getWorksheet("Satış Faturaları")!.getCell("A4").value).toBe("Bu dönemde kayıt yok.");
  });
});

describe("dosya adı", () => {
  it("ASCII güvenli + UTF-8 adı", () => {
    expect(exportFileName(report, "xlsx")).toBe(
      `attachment; filename="mali-musavir_2026-11-01_2026-11-30.xlsx"; filename*=UTF-8''mali-musavir_2026-11-01_2026-11-30.xlsx`,
    );
    expect(exportFileName(report, "csv", "icmal")).toContain("_icmal.csv");
  });
});
