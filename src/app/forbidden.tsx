import Link from "next/link";
import { ShieldAlertIcon } from "lucide-react";

/** forbidden() — ör. Üstün Göz'e yetkisiz erişim. */
export default function Forbidden() {
  return (
    <div className="grid min-h-[60vh] place-items-center px-4">
      <div className="max-w-md space-y-3 text-center">
        <ShieldAlertIcon className="mx-auto size-10 text-amber-600" />
        <h1 className="text-xl font-semibold">403 · Erişim engellendi</h1>
        <p className="text-sm text-muted-foreground">Bu alan yalnızca süper admin yetkisine sahip kullanıcılara açıktır.</p>
        <Link href="/" className="inline-block text-sm font-medium text-primary hover:underline">
          Genel Bakış&apos;a dön
        </Link>
      </div>
    </div>
  );
}
