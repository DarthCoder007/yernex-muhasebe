import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { projectLinkSchema } from "@/lib/validations/project";
import { authorize, parseOrThrow, type Actor } from "./context";

/** Fatura / gider formundan gelen opsiyonel proje kimliğini doğrular (başka şirketin projesi bağlanamaz). */
export async function resolveProjectId(companyId: string, projectId: string | null | undefined): Promise<string | null> {
  if (!projectId) return null;
  const p = await prisma.project.findFirst({ where: { id: projectId, companyId }, select: { id: true } });
  if (!p) throw new ServiceError("NOT_FOUND", "Proje bulunamadı.", { projectId: ["Proje bulunamadı"] });
  return p.id;
}

export type ProjectLinkResult = { id: string; project: { id: string; name: string } | null };

/**
 * V3-6 · Mevcut (geçmiş) bir fatura veya gideri projeye bağlar / bağlantıyı kaldırır (`projectId: null`).
 * Yalnızca analitik bir etikettir: onaylı/ödenmiş belgelerde de serbesttir, muhasebe tutarlarını değiştirmez.
 */
export async function linkRecordToProject(actor: Actor, kind: "invoice" | "expense", id: string, input: unknown): Promise<ProjectLinkResult> {
  await authorize(actor, "write");
  const { projectId: raw } = parseOrThrow(projectLinkSchema, input ?? {});
  const projectId = await resolveProjectId(actor.companyId, raw);
  const where = { id, companyId: actor.companyId };
  const n =
    kind === "invoice"
      ? await prisma.invoice.updateMany({ where, data: { projectId } })
      : await prisma.expense.updateMany({ where, data: { projectId } });
  if (n.count !== 1) throw new ServiceError("NOT_FOUND", kind === "invoice" ? "Fatura bulunamadı." : "Gider bulunamadı.");
  const project = projectId ? await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true } }) : null;
  return { id, project };
}
