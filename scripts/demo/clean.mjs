// DEMO verilerini siler. Yalnızca demo kullanıcının üyesi olduğu VE adı "DEMO-" ile başlayan
// şirketlere dokunur; ardından demo kullanıcıyı siler. Canlı (gerçek) kayıtlara erişmez.
// Çalıştırma: npm run demo:clean
import { PrismaClient } from "@prisma/client";

export const DEMO_EMAIL = "demo-test@yernex-demo.invalid";

export async function cleanDemo(prisma) {
  const user = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true } });
  const companies = user
    ? await prisma.company.findMany({
        where: { name: { startsWith: "DEMO-" }, members: { some: { userId: user.id } } },
        select: { id: true, name: true },
      })
    : [];
  for (const c of companies) {
    // Allocation → Invoice/Expense FK'ları Restrict: önce bağlar, sonra şirket (cascade).
    await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId: c.id } } });
    await prisma.company.delete({ where: { id: c.id } });
    console.log(`  silindi: ${c.name}`);
  }
  if (user) {
    await prisma.user.delete({ where: { id: user.id } });
    console.log(`  silindi: ${DEMO_EMAIL}`);
  }
  if (!user && companies.length === 0) console.log("  temizlenecek demo verisi yok");
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("clean.mjs")) {
  const prisma = new PrismaClient();
  console.log("DEMO verileri temizleniyor…");
  try {
    await cleanDemo(prisma);
  } finally {
    await prisma.$disconnect();
  }
}
