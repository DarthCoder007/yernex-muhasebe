import { withSession } from "@/lib/api/handler";
import { createCompanyForUser, listUserCompanies } from "@/services/company.service";

/** GET /api/v1/companies → kullanıcının üyesi olduğu şirketler */
export async function GET() {
  return withSession((s) => listUserCompanies(s.sub));
}

/** POST /api/v1/companies → yeni şirket (kullanıcı OWNER olur) */
export async function POST(req: Request) {
  return withSession(async (s) => createCompanyForUser(s.sub, await req.json()), { status: 201 });
}
