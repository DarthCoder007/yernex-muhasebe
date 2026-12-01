import { fail, resolveActor, searchParamsOf } from "@/lib/api/handler";
import { exportQuerySchema } from "@/lib/validations/report";
import { parseOrThrow } from "@/services/context";
import { getAccountantReport } from "@/services/report.service";
import { buildCsv, buildXlsx, exportFileName } from "@/services/report-export";

/**
 * GET /api/v1/reports/export?from=&to=&format=xlsx|csv&sheet=satislar|alislar|icmal
 *  - xlsx: tek dosyada 3 sayfa (Satış Faturaları, Alış ve Giderler, Vergi İcmali)
 *  - csv:  `sheet` ile seçilen tek tablo (UTF-8 BOM, `;` ayırıcı, ondalık virgül)
 */
export async function GET(req: Request) {
  try {
    const params = searchParamsOf(req);
    const { format, sheet } = parseOrThrow(exportQuerySchema, params);
    const report = await getAccountantReport(await resolveActor(), params);
    const common = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
    if (format === "csv") {
      return new Response(buildCsv(report, sheet), {
        headers: { ...common, "content-type": "text/csv; charset=utf-8", "content-disposition": exportFileName(report, "csv", sheet) },
      });
    }
    const buf = await buildXlsx(report);
    return new Response(new Uint8Array(buf), {
      headers: {
        ...common,
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": exportFileName(report, "xlsx"),
      },
    });
  } catch (err) {
    return fail(err);
  }
}
