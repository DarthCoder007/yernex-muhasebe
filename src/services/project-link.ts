import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";

/** Fatura / gider formundan gelen opsiyonel proje kimliğini doğrular (başka şirketin projesi bağlanamaz). */
export async function resolveProjectId(companyId: string, projectId: string | null | undefined): Promise<string | null> {
  if (!projectId) return null;
  const p = await prisma.project.findFirst({ where: { id: projectId, companyId }, select: { id: true } });
  if (!p) throw new ServiceError("NOT_FOUND", "Proje bulunamadı.", { projectId: ["Proje bulunamadı"] });
  return p.id;
}
