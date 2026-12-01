import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Kayıt Ol" };

export default function RegisterPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">YERNEX hesabınızı oluşturun</h1>
        <p className="text-sm text-muted-foreground">
          Kayıttan sonra şirket bilgilerinizi birkaç adımda tanımlayacağız.
        </p>
      </div>
      <RegisterForm />
      <p className="text-center text-sm text-muted-foreground">
        Zaten hesabınız var mı?{" "}
        <Link href="/giris" className="font-medium text-foreground underline-offset-4 hover:underline">
          Giriş yapın
        </Link>
      </p>
    </div>
  );
}
