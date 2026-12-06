"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, LogOutIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/app/(auth)/actions";

type Props = {
  label?: string;
  variant?: "outline" | "ghost" | "link";
  className?: string;
};

/**
 * Oturumu kapatıp /giris'e gönderir. Şirket kurulum sihirbazında kilitlenmeyi önler:
 * şirketi olmayan kullanıcı /giris'e gidemez (proxy → / → /sirket-olustur), bu yüzden
 * çıkış buradan yapılabilmelidir.
 *
 * POST /api/v1/auth/logout çerezleri siler; ardından /giris'e geçilir ve router önbelleği
 * yenilenir (eski oturumun sayfaları geri tuşuyla gelmez). API'ye ulaşılamazsa aynı işi
 * yapan server action'a düşer.
 */
export function SwitchAccountButton({ label = "Farklı Hesapla Giriş Yap", variant = "outline", className }: Props) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      const res = await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" });
      if (!res.ok) throw new Error(String(res.status));
      router.replace("/giris");
      router.refresh();
    } catch {
      await logoutAction();
    }
  }

  return (
    <Button type="button" variant={variant} onClick={signOut} disabled={pending} className={className}>
      {pending ? <Loader2Icon className="animate-spin" /> : <LogOutIcon />}
      {label}
    </Button>
  );
}
