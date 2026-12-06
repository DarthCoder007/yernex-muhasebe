import { readBody, withActor } from "@/lib/api/handler";
import { createLeave, listLeaves } from "@/services/team.service";

/** GET /api/v1/employees/leaves — şirketin izin kayıtları */
export async function GET() {
  return withActor((actor) => listLeaves(actor));
}

/** POST /api/v1/employees/leaves — `{ employeeId, leaveType?, startDate, endDate, status?: "APPROVED" | "PENDING", notes? }` */
export async function POST(req: Request) {
  return withActor(async (actor) => createLeave(actor, (await readBody(req)).body), { status: 201 });
}
