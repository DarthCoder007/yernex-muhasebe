import { z } from "zod";
import { periodForPreset } from "@/lib/report-calc";
import { dateOnlySchema, todayIstanbul } from "./common";

const MAX_DAYS = 3 * 366;

/**
 * Rapor dönemi. `from`/`to` (veya Türkçe `bas`/`bit`) verilmezse içinde bulunulan ay.
 * En fazla ~3 yıllık aralık.
 */
export const reportPeriodSchema = z
  .object({
    from: z.preprocess((v) => v || undefined, dateOnlySchema.optional()),
    to: z.preprocess((v) => v || undefined, dateOnlySchema.optional()),
  })
  .transform((d, ctx) => {
    const month = periodForPreset("bu-ay", todayIstanbul());
    const from = d.from ?? month.from;
    const to = d.to ?? (d.from ? todayIstanbul() : month.to);
    if (to < from) {
      ctx.addIssue({ code: "custom", path: ["to"], message: "Bitiş tarihi başlangıçtan önce olamaz" });
      return z.NEVER;
    }
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
    if (days > MAX_DAYS) {
      ctx.addIssue({ code: "custom", path: ["to"], message: "Rapor dönemi en fazla 3 yıl olabilir" });
      return z.NEVER;
    }
    return { from, to };
  });
export type ReportPeriodInput = z.input<typeof reportPeriodSchema>;

export const EXPORT_SHEETS = ["satislar", "alislar", "icmal"] as const;
export type ExportSheet = (typeof EXPORT_SHEETS)[number];

export const exportQuerySchema = z.object({
  format: z.enum(["xlsx", "csv"], { error: "format xlsx veya csv olmalıdır" }).default("xlsx"),
  sheet: z.enum(EXPORT_SHEETS, { error: "sheet: satislar, alislar veya icmal" }).default("satislar"),
});
