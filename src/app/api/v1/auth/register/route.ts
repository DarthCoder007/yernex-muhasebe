import { ok, fail } from "@/lib/api/handler";
import { startSession } from "@/lib/auth/session";
import { registerUser } from "@/services/auth.service";

/** POST /api/v1/auth/register → { data: { token, user } } (web için cookie de set edilir) */
export async function POST(req: Request) {
  try {
    const session = await registerUser(await req.json());
    const token = await startSession(session);
    return ok({ token, user: { id: session.sub, email: session.email, name: session.name } }, { status: 201 });
  } catch (err) {
    return fail(err);
  }
}
