import { readBody, searchParamsOf, withActor } from "@/lib/api/handler";
import { createProposal, listProposals } from "@/services/proposal.service";

/** GET /api/v1/proposals?status=SENT — teklifler + huni özeti (açık tutar, kazanma oranı). */
export async function GET(req: Request) {
  return withActor((actor) => listProposals(actor, searchParamsOf(req)));
}

/**
 * POST /api/v1/proposals — teklif oluşturur (DRAFT, numara TKL-YYYY-NNNN).
 * `{ contactId, title, issueDate?, validUntil?, currency?, exchangeRate?, projectId?, notes?, items: [{ name, quantity, unitPrice, vatRate, … }] }`
 */
export async function POST(req: Request) {
  return withActor(async (actor) => createProposal(actor, (await readBody(req)).body), { status: 201 });
}
