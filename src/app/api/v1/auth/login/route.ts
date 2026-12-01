import { ok, fail } from "@/lib/api/handler";
import { startSession } from "@/lib/auth/session";
import { authenticateUser } from "@/services/auth.service";

/** POST /api/v1/auth/login → { data: { token, user } } — mobil istemci token'ı Bearer olarak saklar. */
export async function POST(req: Request) {
  try {
    const session = await authenticateUser(await req.json());
    const token = await startSession(session);
    return ok({ token, user: { id: session.sub, email: session.email, name: session.name } });
  } catch (err) {
    return fail(err);
  }
}
