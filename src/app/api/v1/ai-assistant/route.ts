import { readBody, withActor } from "@/lib/api/handler";
import { runAssistant } from "@/services/ai-assistant.service";

/**
 * POST /api/v1/ai-assistant — YERNEX AI
 * Gövde: { message: string, command?: "VAT" | "OVERDUE" | "CASHFLOW" | "KKEG" }
 * Yanıt: { data: AiResponse } — niyet, kısa yanıt, ≤3 madde, ön doldurma aksiyonu veya canlı rakamlar.
 */
export async function POST(req: Request) {
  return withActor(async (actor) => runAssistant(actor, (await readBody(req)).body));
}
