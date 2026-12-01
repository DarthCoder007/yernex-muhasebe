import { withSession } from "@/lib/api/handler";
import { getCurrentUser } from "@/lib/auth/session";
import { listUserCompanies } from "@/services/company.service";

/** GET /api/v1/auth/me → oturumdaki kullanıcı ve üyesi olduğu şirketler */
export async function GET() {
  return withSession(async (s) => ({
    user: {
      id: s.sub,
      email: s.email,
      name: s.name,
      isSuperAdmin: (await getCurrentUser())?.isSuperAdmin ?? false,
      mustChangePassword: (await getCurrentUser())?.mustChangePassword ?? false,
    },
    companies: await listUserCompanies(s.sub),
  }));
}
