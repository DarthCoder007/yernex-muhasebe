/**
 * V2.1-B2 · Banka ekstresi ayrıştırıcı — saf fonksiyonlar (veritabanı yok).
 *
 * Garanti BBVA, Akbank, Enpara, QNB, İş Bankası, Yapı Kredi, Ziraat vb. ekstreleri başlık satırının
 * üstünde banka/hesap bilgisi, altında toplam satırları içerebilir. Bu yüzden:
 *  1. İlk 40 satırda tarih + açıklama + (tutar | borç/alacak) başlıklarını içeren satır aranır.
 *  2. Kullanıcı önizlemede sütun eşlemesini değiştirebilir (`ColumnMapping`).
 *  3. Tutar tek sütunsa işaretiyle, borç/alacak ayrıysa `alacak − borç` olarak okunur
 *     (ekstre bankanın bakış açısıyla yazılır: Alacak = hesaba giriş, Borç = çıkış).
 *  4. Tarihi veya tutarı okunamayan satırlar (devreden bakiye, toplamlar) atlanır ve nedeni raporlanır.
 *
 * Mükerrer koruması: her satır için `tarih | tutar | referans-veya-açıklama | aynı anahtarın kaçıncı
 * tekrarı` parmak izi üretilir; hesap kimliğiyle SHA-256'lanıp `Transaction.importHash`'e yazılır.
 */
import { createHash } from "node:crypto";
import { Decimal } from "@/lib/money";
import { fold, guessCategory, parseTrNumber, type CategoryLike } from "@/lib/ai/intent-parser";
import type { ColumnMapping, ColumnRole } from "./statement-types";

export { COLUMN_ROLES, COLUMN_ROLE_LABEL, type ColumnMapping, type ColumnRole } from "./statement-types";

export type Cell = string | number | Date | null | undefined;

export type StatementRow = {
  /** Dosyadaki satır numarası (1'den) */
  line: number;
  date: string;
  description: string;
  /** İşaretli tutar: + giriş, − çıkış ("1250.50", "-300.00") */
  amount: string;
  reference: string | null;
  balance: string | null;
};

export type SkippedLine = { line: number; reason: string };

export type ParsedStatement = {
  headerRow: number | null;
  headers: string[];
  mapping: ColumnMapping;
  rows: StatementRow[];
  skipped: SkippedLine[];
  bank: string | null;
};

export const MAX_STATEMENT_ROWS = 1000;

// -----------------------------------------------------------------------------
// Metin / CSV
// -----------------------------------------------------------------------------

/** UTF-8 (BOM'lu/BOM'suz) dener; geçersizse Türkçe Windows kod sayfası (1254) ile çözer. */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1254").decode(bytes);
  }
}

/** İlk 10 satırda en tutarlı ayırıcı: `;` (Türkçe Excel), `\t`, `,`, `|`. */
export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10);
  let best = ";";
  let bestScore = -1;
  for (const d of [";", "\t", ",", "|"]) {
    const counts = lines.map((l) => splitCsvLine(l, d).length);
    const max = Math.max(0, ...counts);
    if (max < 2) continue;
    // En sık görülen sütun sayısı × o sayıya sahip satır sayısı
    const freq = counts.filter((c) => c === max).length;
    const score = max * freq;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

function splitCsvLine(line: string, d: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === d) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** RFC 4180 uyumlu CSV: tırnak içinde ayırıcı ve satır sonu desteklenir. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
      continue;
    }
    if (ch === '"') q = true;
    else if (ch === delimiter) {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += ch;
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

// -----------------------------------------------------------------------------
// Hücre çözümleme
// -----------------------------------------------------------------------------

const cellText = (c: Cell) => (c === null || c === undefined ? "" : c instanceof Date ? c.toISOString() : String(c)).trim();

/** Excel seri tarihi (1900 sistemi) → YYYY-MM-DD */
function excelSerialToIso(n: number) {
  const ms = Math.round((n - 25569) * 86_400_000);
  return new Date(ms).toISOString().slice(0, 10);
}

function validIso(y: number, m: number, d: number) {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (y < 2000 || y > 2100) return null;
  return dt.toISOString().slice(0, 10);
}

/** GG.AA.YYYY [SS:DD], GG/AA/YYYY, GG-AA-YYYY, GG.AA.YY, YYYY-AA-GG, Excel Date / seri numarası. */
export function parseDateCell(c: Cell): string | null {
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? null : c.toISOString().slice(0, 10);
  if (typeof c === "number") return c > 30_000 && c < 80_000 ? excelSerialToIso(c) : null;
  const s = cellText(c);
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T]|$)/);
  if (m) return validIso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})(?:\s|$)/);
  if (m) return validIso(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

/**
 * "1.234,56" · "-1.234,56" · "1,234.56" · "(1.234,56)" · "1.234,56-" · "+500,00 TL" · "1.234,56 B" (Borç) → Decimal.
 * Boş veya sayısal olmayan hücre → null.
 */
export function parseAmountCell(c: Cell): Decimal | null {
  if (typeof c === "number") return Number.isFinite(c) ? new Decimal(c).toDecimalPlaces(2) : null;
  let s = cellText(c);
  if (!s) return null;
  let neg = false;
  s = s.replace(/\b(TL|TRY|USD|EUR)\b|[₺$€]/gi, "").trim();
  const bm = s.match(/\s*\b([BA])$/i);
  if (bm) {
    neg = bm[1].toUpperCase() === "B";
    s = s.slice(0, -bm[0].length).trim();
  }
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1).trim();
  }
  if (s.endsWith("-")) {
    neg = !neg;
    s = s.slice(0, -1).trim();
  }
  if (/^[-−]/.test(s)) {
    neg = !neg;
    s = s.slice(1).trim();
  } else if (s.startsWith("+")) s = s.slice(1).trim();
  // "1.234.567" gibi yalnız binlik noktalı veya "1234,5" gibi tek virgüllü biçimler parseTrNumber'da
  const d = parseTrNumber(s);
  if (!d) return null;
  const v = d.toDecimalPlaces(2);
  return neg ? v.neg() : v;
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

// -----------------------------------------------------------------------------
// Başlık tanıma
// -----------------------------------------------------------------------------

const HEADER_RX: [ColumnRole, RegExp][] = [
  ["balance", /bakiye|balance/],
  ["reference", /referans|dekont|fis no|fis numara|islem no|ref\.? ?no|^ref$|reference/],
  ["debit", /^borc|borc tutar|cikan|giden|debit|para cikisi/],
  ["credit", /^alacak|alacak tutar|giren|gelen tutar|credit|para girisi/],
  ["amount", /^tutar|islem tutari|^amount|^miktar|^tutar \(/],
  ["date", /islem tarihi|^tarih|tarih$|valor|^date|transaction date/],
  ["description", /aciklama|islem detay|description|^detay|^islem$|islem adi|islem turu|karsi taraf|^bilgi/],
];

function roleOf(header: string): ColumnRole | null {
  const f = collapse(fold(header)).replace(/[:*]/g, "");
  if (!f) return null;
  for (const [role, rx] of HEADER_RX) if (rx.test(f)) return role;
  return null;
}

/** Bir satırı başlık olarak yorumlar; tarih + açıklama + (tutar | borç/alacak) bulunamazsa null. */
export function mappingFromHeader(cells: Cell[]): ColumnMapping | null {
  const m: ColumnMapping = {};
  cells.forEach((c, i) => {
    const role = roleOf(cellText(c));
    // Aynı rolün ilk sütunu kazanır ("İşlem Tarihi" "Valör"den önce gelir)
    if (role && m[role] === undefined) m[role] = i;
  });
  const hasMoney = m.amount !== undefined || m.debit !== undefined || m.credit !== undefined;
  if (m.date === undefined || m.description === undefined || !hasMoney) return null;
  return m;
}

const BANKS: [string, RegExp][] = [
  ["Garanti BBVA", /garanti/],
  ["Akbank", /akbank/],
  ["Enpara", /enpara/],
  ["QNB", /qnb|finansbank/],
  ["İş Bankası", /is ?bankasi|isbank|isbankasi/],
  ["Yapı Kredi", /yapi ?kredi/],
  ["Ziraat Bankası", /ziraat/],
  ["VakıfBank", /vakif/],
  ["Halkbank", /halk ?bank/],
  ["DenizBank", /denizbank/],
  ["TEB", /\bteb\b|ekonomi bankasi/],
  ["Kuveyt Türk", /kuveyt/],
];

export function detectBank(grid: Cell[][]): string | null {
  const text = fold(grid.slice(0, 15).flat().map(cellText).join(" "));
  return BANKS.find(([, rx]) => rx.test(text))?.[0] ?? null;
}

// -----------------------------------------------------------------------------
// Ayrıştırma
// -----------------------------------------------------------------------------

export function findHeader(grid: Cell[][]): { headerRow: number; mapping: ColumnMapping } | null {
  for (let i = 0; i < Math.min(grid.length, 40); i++) {
    const m = mappingFromHeader(grid[i]);
    if (m) return { headerRow: i, mapping: m };
  }
  return null;
}

/**
 * Izgarayı satırlara çevirir. `override` verilirse otomatik tanıma yerine o eşleme ve başlık satırı kullanılır.
 * Başlık bulunamazsa satırlar boş döner; arayüz kullanıcıdan eşleme ister.
 */
export function parseStatementGrid(grid: Cell[][], override?: { headerRow: number; mapping: ColumnMapping }): ParsedStatement {
  const found = override ?? findHeader(grid);
  const bank = detectBank(grid);
  if (!found) return { headerRow: null, headers: (grid[0] ?? []).map(cellText), mapping: {}, rows: [], skipped: [], bank };

  const { headerRow, mapping } = found;
  const headers = (grid[headerRow] ?? []).map(cellText);
  const rows: StatementRow[] = [];
  const skipped: SkippedLine[] = [];

  for (let i = headerRow + 1; i < grid.length; i++) {
    const r = grid[i];
    const line = i + 1;
    if (!r || r.every((c) => cellText(c) === "")) continue;
    if (rows.length >= MAX_STATEMENT_ROWS) {
      skipped.push({ line, reason: `En fazla ${MAX_STATEMENT_ROWS} satır içe aktarılabilir` });
      break;
    }
    const at = (role: ColumnRole) => (mapping[role] === undefined ? undefined : r[mapping[role]!]);

    let amount: Decimal | null;
    if (mapping.amount !== undefined) {
      amount = parseAmountCell(at("amount"));
    } else {
      const debit = parseAmountCell(at("debit"))?.abs() ?? null;
      const credit = parseAmountCell(at("credit"))?.abs() ?? null;
      amount = debit === null && credit === null ? null : (credit ?? new Decimal(0)).minus(debit ?? 0);
    }
    const date = parseDateCell(at("date"));
    const description = collapse(cellText(at("description")));

    if (!date) {
      // Devreden bakiye / toplam / alt bilgi satırları
      skipped.push({ line, reason: description ? `Tarih okunamadı (“${description.slice(0, 40)}”)` : "Tarih okunamadı" });
      continue;
    }
    if (!amount) {
      skipped.push({ line, reason: "Tutar okunamadı" });
      continue;
    }
    if (amount.isZero()) {
      skipped.push({ line, reason: "Tutar sıfır" });
      continue;
    }
    if (mapping.invert) amount = amount.neg();

    const ref = collapse(cellText(at("reference")));
    const bal = parseAmountCell(at("balance"));
    rows.push({
      line,
      date,
      description: description.slice(0, 500) || "—",
      amount: amount.toFixed(2),
      reference: ref ? ref.slice(0, 100) : null,
      balance: bal ? bal.toFixed(2) : null,
    });
  }
  return { headerRow, headers, mapping, rows, skipped, bank };
}

// -----------------------------------------------------------------------------
// Mükerrer parmak izi
// -----------------------------------------------------------------------------

const normDesc = (s: string) => fold(s).replace(/[^a-z0-9]+/g, " ").trim().slice(0, 120);

/** Hesap içinde satırın kimliği: tarih | tutar | (referans varsa referans, yoksa açıklama). */
export function fingerprintKey(r: Pick<StatementRow, "date" | "amount" | "description" | "reference">) {
  const ident = r.reference ? `ref:${normDesc(r.reference)}` : `desc:${normDesc(r.description)}`;
  return `${r.date}|${new Decimal(r.amount).toFixed(2)}|${ident}`;
}

/**
 * Satırların içe aktarma hash'leri. Aynı gün aynı tutarlı aynı açıklamalı iki gerçek işlem
 * birbirini ezmesin diye anahtarın dosyadaki tekrar sırası eklenir (#1, #2 …).
 * Aynı dosya tekrar yüklendiğinde aynı hash'ler üretilir → "Zaten içe aktarılmış".
 */
export function importHashes(accountId: string, rows: Pick<StatementRow, "date" | "amount" | "description" | "reference">[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const key = fingerprintKey(r);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return createHash("sha256").update(`${accountId}|${key}#${n}`).digest("hex");
  });
}

// -----------------------------------------------------------------------------
// Eşleştirme önerileri
// -----------------------------------------------------------------------------

export type OpenDocument = {
  id: string;
  kind: "INVOICE" | "EXPENSE";
  /** SATIS: gelen para · ALIS / gider: giden para */
  direction: "IN" | "OUT";
  number: string | null;
  contactName: string | null;
  description?: string | null;
  remaining: string;
  date: string;
};

export type MatchSuggestion = {
  kind: "INVOICE" | "EXPENSE";
  id: string;
  label: string;
  remaining: string;
  score: number;
  reasons: string[];
};

const LEGAL = /^(ltd|sti|limited|sirketi|sirket|as|a s|anonim|san|tic|ve|ticaret|sanayi|ith|ihr|paz|hiz|hizmetleri|bilisim|teknoloji|danismanlik|insaat)$/;

/** Unvanın ayırt edici kelimeleri ("ACME YAZILIM LTD. ŞTİ." → ["acme", "yazilim"]). */
export function significantTokens(name: string): string[] {
  return normDesc(name)
    .split(" ")
    .filter((t) => t.length >= 3 && !LEGAL.test(t));
}

/** Satırı açık belgelerle puanlar: tutar (60/25), unvan (35/25/15), fatura no (40). Eşik 50. */
export function scoreMatch(row: Pick<StatementRow, "amount" | "description" | "reference">, doc: OpenDocument): MatchSuggestion | null {
  const amt = new Decimal(row.amount);
  if ((amt.gt(0) ? "IN" : "OUT") !== doc.direction) return null;
  const abs = amt.abs();
  const rem = new Decimal(doc.remaining);
  if (rem.lte(0) || abs.gt(rem)) return null; // fazla ödeme önerilmez

  const text = normDesc(`${row.description} ${row.reference ?? ""}`);
  const compact = text.replace(/ /g, "");
  const reasons: string[] = [];
  let score = 0;

  if (abs.eq(rem)) {
    score += 60;
    reasons.push("Tutar kalan bakiyeyle aynı");
  }
  if (doc.number && doc.number.length >= 4 && compact.includes(normDesc(doc.number).replace(/ /g, ""))) {
    score += 40;
    reasons.push("Açıklamada belge numarası geçiyor");
  }
  const tokens = doc.contactName ? significantTokens(doc.contactName) : [];
  if (tokens.length) {
    const hit = tokens.filter((t) => text.split(" ").some((w) => w === t || (t.length >= 5 && w.startsWith(t.slice(0, 5))))).length;
    const nameScore = hit === tokens.length ? 35 : hit * 2 >= tokens.length ? 25 : hit > 0 ? 15 : 0;
    if (nameScore) {
      score += nameScore;
      reasons.push("Açıklamada cari unvanı geçiyor");
    }
  }
  if (!abs.eq(rem) && score > 0) {
    score += 10;
    reasons.push("Kısmi ödeme olabilir");
  }
  if (score < 50) return null;
  const label =
    doc.kind === "INVOICE"
      ? `${doc.number ?? "Fatura"} · ${doc.contactName ?? "—"}`
      : `Gider: ${doc.description ?? doc.contactName ?? "—"}`;
  return { kind: doc.kind, id: doc.id, label, remaining: doc.remaining, score: Math.min(100, score), reasons };
}

/** En iyi 3 belge önerisi (puana, sonra tarihe göre). */
export function suggestDocuments(row: Pick<StatementRow, "amount" | "description" | "reference">, docs: OpenDocument[]): MatchSuggestion[] {
  return docs
    .map((d) => ({ d, m: scoreMatch(row, d) }))
    .filter((x): x is { d: OpenDocument; m: MatchSuggestion } => x.m !== null)
    .sort((a, b) => b.m.score - a.m.score || a.d.date.localeCompare(b.d.date))
    .slice(0, 3)
    .map((x) => x.m);
}

/** Çıkış hareketi için gider kategorisi önerisi (anahtar kelime; banka ücretleri öncelikli). */
export function suggestCategory<T extends CategoryLike>(description: string, categories: T[]): T | null {
  return guessCategory(description, categories);
}
