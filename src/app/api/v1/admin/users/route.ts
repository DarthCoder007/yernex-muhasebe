import { searchParamsOf, withAdmin } from "@/lib/api/handler";
import { listAdminUsers } from "@/services/admin.service";

/** GET /api/v1/admin/users?q=&status=all|active|suspended|admin&page= → kullanıcı & şirket tablosu */
export async function GET(req: Request) {
  return withAdmin((userId) => listAdminUsers(userId, searchParamsOf(req)));
}
