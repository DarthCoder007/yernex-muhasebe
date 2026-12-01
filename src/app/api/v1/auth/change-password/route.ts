import { fail, ok } from "@/lib/api/handler";
import { getCurrentUser, startSession } from "@/lib/auth/session";
import { ServiceError } from "@/lib/errors";
import { changePassword } from "@/services/auth.service";

/**
 * POST /api/v1/auth/change-password { currentPassword, password, passwordConfirm }
 * → { data: { token } } — eski oturumlar geçersizleşir, yeni token (web'de çerez) döner.
 * Geçici şifreyle (mustChangePassword) giriş yapmış kullanıcılar da bu uç noktayı kullanabilir.
 */
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new ServiceError("UNAUTHORIZED", "Oturum açmanız gerekiyor.");
    const token = await startSession(await changePassword(user.id, await req.json()));
    return ok({ token });
  } catch (err) {
    return fail(err);
  }
}
