import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Geçerli bir e-posta adresi girin")),
  password: z.string().min(1, "Şifre zorunludur"),
});

/** Kayıt ve şifre değişiminde ortak şifre kuralı. */
export const passwordRule = z
  .string()
  .min(8, "Şifre en az 8 karakter olmalıdır")
  .max(72, "Şifre en fazla 72 karakter olabilir")
  .regex(/[A-Za-zÇĞİÖŞÜçğıöşü]/, "Şifre en az bir harf içermelidir")
  .regex(/\d/, "Şifre en az bir rakam içermelidir");

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Mevcut (veya geçici) şifrenizi girin"),
    password: passwordRule,
    passwordConfirm: z.string(),
  })
  .refine((d) => d.password === d.passwordConfirm, { path: ["passwordConfirm"], message: "Şifreler eşleşmiyor" })
  .refine((d) => d.password !== d.currentPassword, { path: ["password"], message: "Yeni şifre mevcut şifreyle aynı olamaz" });

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Ad soyad en az 2 karakter olmalıdır").max(100),
    email: z.string().trim().toLowerCase().pipe(z.email("Geçerli bir e-posta adresi girin")),
    password: z
      .string()
      .min(8, "Şifre en az 8 karakter olmalıdır")
      .max(72, "Şifre en fazla 72 karakter olabilir")
      .regex(/[A-Za-zÇĞİÖŞÜçğıöşü]/, "Şifre en az bir harf içermelidir")
      .regex(/\d/, "Şifre en az bir rakam içermelidir"),
    passwordConfirm: z.string(),
  })
  .refine((d) => d.password === d.passwordConfirm, {
    path: ["passwordConfirm"],
    message: "Şifreler eşleşmiyor",
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
