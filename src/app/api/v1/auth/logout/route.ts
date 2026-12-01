import { ok } from "@/lib/api/handler";
import { endSession } from "@/lib/auth/session";

/** POST /api/v1/auth/logout — web cookie'sini temizler. Mobil istemci token'ı yerelde siler. */
export async function POST() {
  await endSession();
  return ok({ success: true });
}
