import { searchParamsOf, withAdmin } from "@/lib/api/handler";
import { listAdminCompanies } from "@/services/admin.service";

/** GET /api/v1/admin/companies?q=&page= → tüm şirketler */
export async function GET(req: Request) {
  return withAdmin((userId) => listAdminCompanies(userId, searchParamsOf(req)));
}
