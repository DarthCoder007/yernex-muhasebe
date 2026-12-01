import { z } from "zod";
import { isValidTckn, isValidVkn } from "./tax-id";
import { formBoolean, optionalText } from "./common";

export const COMPANY_TYPES = [
  { value: "SAHIS", label: "Şahıs İşletmesi" },
  { value: "LTD", label: "Limited Şirket (Ltd. Şti.)" },
  { value: "AS", label: "Anonim Şirket (A.Ş.)" },
] as const;

export const createCompanySchema = z
  .object({
    name: z.string().trim().min(2, "Şirket ünvanı en az 2 karakter olmalıdır").max(250),
    type: z.enum(["SAHIS", "LTD", "AS"], { error: "Şirket türü seçin" }),
    taxNumber: z.string().trim().regex(/^\d{10,11}$/, "VKN 10, TCKN 11 haneli olmalıdır"),
    taxOffice: z.string().trim().min(2, "Vergi dairesi zorunludur").max(100),
    tradeRegistryNo: optionalText(30),
    mersisNo: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || /^\d{16}$/.test(v), "MERSİS No 16 haneli olmalıdır"),
    isEInvoiceUser: formBoolean.default(false),
  })
  .superRefine((d, ctx) => {
    const n = d.taxNumber;
    if (d.type !== "SAHIS" && n.length !== 10) {
      ctx.addIssue({
        code: "custom",
        path: ["taxNumber"],
        message: "Ltd. ve A.Ş. için 10 haneli VKN girilmelidir",
      });
      return;
    }
    if (n.length === 10 && !isValidVkn(n)) {
      ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "Geçersiz VKN (kontrol hanesi tutmuyor)" });
    }
    if (n.length === 11 && !isValidTckn(n)) {
      ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "Geçersiz TCKN (kontrol hanesi tutmuyor)" });
    }
  })
  .transform((d) => ({
    ...d,
    taxIdType: d.taxNumber.length === 11 ? ("TCKN" as const) : ("VKN" as const),
  }));

export type CreateCompanyInput = z.input<typeof createCompanySchema>;
export type CreateCompanyData = z.output<typeof createCompanySchema>;
