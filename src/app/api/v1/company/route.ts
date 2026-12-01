import { withActor } from "@/lib/api/handler";
import { authorize } from "@/services/context";
import { getCompanyDetails, updateCompany } from "@/services/company.service";

/** GET /api/v1/company → aktif şirketin bilgileri + ortaklar/yönetim kurulu + eksik zorunlu alanlar */
export async function GET() {
  return withActor(async (actor) => {
    await authorize(actor, "read");
    return getCompanyDetails(actor.companyId);
  });
}

/** PATCH /api/v1/company → şirket bilgilerini güncelle (yalnızca OWNER/ADMIN; tür ve VKN/TCKN sabit) */
export async function PATCH(req: Request) {
  return withActor(async (actor) => updateCompany(actor, await req.json()));
}
