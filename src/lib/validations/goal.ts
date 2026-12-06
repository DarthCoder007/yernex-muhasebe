import { z } from "zod";
import { GOAL_METRICS, periodRange } from "@/lib/goals/progress";
import { dateOnlySchema } from "./common";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

export const goalSchema = z.object({
  title: z.string({ error: "Hedef başlığı girin" }).trim().min(2, "Hedef başlığı girin").max(160),
  metricType: z.enum(GOAL_METRICS, { error: "Metrik seçin" }),
  targetValue: z.preprocess(
    (v) => (typeof v === "string" ? Number(v.replace(/\./g, "").replace(",", ".")) : v),
    z.number({ error: "Hedef değer sayı olmalıdır" }).positive("Hedef değer sıfırdan büyük olmalıdır").max(9_999_999_999_999),
  ),
  periodLabel: z
    .string({ error: "Dönem girin" })
    .trim()
    .max(20)
    .refine((v) => periodRange(v) !== null, "Dönem \"2026 Q4\", \"2026 H1\", \"2026\" veya \"2026-11\" biçiminde olmalıdır"),
  dueDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()).transform((v) => v ?? null),
});
export type GoalInput = z.input<typeof goalSchema>;

