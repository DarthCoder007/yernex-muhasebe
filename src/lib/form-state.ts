import { unstable_rethrow } from "next/navigation";
import { ServiceError } from "@/lib/errors";

/** Server action'ların useActionState ile döndürdüğü ortak form durumu. */
export type FormState = {
  success?: boolean;
  /** Başarılı oluşturma/güncellemede kaydın id'si. */
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  values?: Record<string, string>;
};

export function toFormState(err: unknown, formData?: FormData): FormState {
  unstable_rethrow(err);
  const values = formData
    ? Object.fromEntries(
        [...formData.entries()]
          .filter(([k, v]) => typeof v === "string" && !k.toLowerCase().includes("password"))
          .map(([k, v]) => [k, v as string]),
      )
    : undefined;
  if (err instanceof ServiceError) {
    return { error: err.message, fieldErrors: err.fieldErrors, values };
  }
  console.error("[action] beklenmeyen hata", err);
  return { error: "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.", values };
}
