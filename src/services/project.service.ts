/**
 * V3-2 · Proje & iş kârlılığı.
 *
 * Fatura ve giderler opsiyonel `projectId` ile projeye bağlanır. Kârlılık `lib/projects/profitability`
 * ile hesaplanır: gelir = onaylı satış faturalarının KDV hariç matrahı (TL), maliyet = onaylı alış faturaları +
 * giderlerin net tutarı (TL). Bütçe proje para birimindedir; döviz bütçe güncel TCMB satış kuruyla TL'ye çevrilir.
 */
import { Prisma, type Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, round2, toDecimal, type CurrencyCode } from "@/lib/money";
import { dateOnlyToDate } from "@/lib/validations/common";
import { projectSchema, projectStatusSchema } from "@/lib/validations/project";
import { expenseNetTry, invoiceNetTry, projectFigures, type ProjectFigures, type ProjectStatus } from "@/lib/projects/profitability";
import { authorize, parseOrThrow, type Actor } from "./context";
import { getTcmbRates } from "./exchange-rate.service";

export type ProjectDTO = {
  id: string;
  name: string;
  status: ProjectStatus;
  contact: { id: string; name: string } | null;
  budgetAmount: string | null;
  currency: CurrencyCode;
  startDate: string | null;
  dueDate: string | null;
  notes: string | null;
  createdAt: string;
  invoiceCount: number;
  expenseCount: number;
  figures: ProjectFigures;
};

export type ProjectInvoiceRow = {
  id: string;
  direction: "SATIS" | "ALIS";
  invoiceNumber: string | null;
  status: string;
  type: string;
  issueDate: string;
  contactName: string;
  currency: CurrencyCode;
  netTry: string;
  counted: boolean;
};
export type ProjectExpenseRow = {
  id: string;
  expenseDate: string;
  categoryName: string;
  description: string | null;
  status: string;
  isKkeg: boolean;
  netTry: string;
  counted: boolean;
};

export type ProjectDetail = ProjectDTO & {
  invoices: ProjectInvoiceRow[];
  expenses: ProjectExpenseRow[];
  proposals: { id: string; proposalNo: string; title: string; status: string; grandTotal: string; currency: CurrencyCode }[];
};

export type ProjectOption = { id: string; name: string; status: ProjectStatus };

const iso = (d: Date) => d.toISOString().slice(0, 10);

const invoiceSelect = {
  id: true,
  projectId: true,
  direction: true,
  status: true,
  type: true,
  invoiceNumber: true,
  issueDate: true,
  currency: true,
  subtotal: true,
  discountTotal: true,
  exchangeRate: true,
  contact: { select: { name: true } },
} satisfies Prisma.InvoiceSelect;
const expenseSelect = {
  id: true,
  projectId: true,
  status: true,
  netAmount: true,
  exchangeRate: true,
  expenseDate: true,
  description: true,
  isKkeg: true,
  category: { select: { name: true } },
} satisfies Prisma.ExpenseSelect;

type InvRow = Prisma.InvoiceGetPayload<{ select: typeof invoiceSelect }>;
type ExpRow = Prisma.ExpenseGetPayload<{ select: typeof expenseSelect }>;
type ProjectRow = Project & { contact: { id: string; name: string } | null };

async function budgetToTry(p: Pick<Project, "budgetAmount" | "currency">, rates: () => Promise<Awaited<ReturnType<typeof getTcmbRates>>["rates"]>) {
  if (p.budgetAmount === null) return null;
  const amount = toDecimal(p.budgetAmount);
  if (p.currency === "TRY") return amount;
  return round2(amount.mul((await rates())[p.currency].selling));
}

function lazyRates() {
  let cached: Promise<Awaited<ReturnType<typeof getTcmbRates>>["rates"]> | null = null;
  return () => (cached ??= getTcmbRates().then((r) => r.rates));
}

function toDTO(p: ProjectRow, invoices: InvRow[], expenses: ExpRow[], budgetTry: Decimal | null): ProjectDTO {
  return {
    id: p.id,
    name: p.name,
    status: p.status,
    contact: p.contact,
    budgetAmount: p.budgetAmount === null ? null : toDecimal(p.budgetAmount).toFixed(2),
    currency: p.currency,
    startDate: p.startDate ? iso(p.startDate) : null,
    dueDate: p.dueDate ? iso(p.dueDate) : null,
    notes: p.notes,
    createdAt: p.createdAt.toISOString(),
    invoiceCount: invoices.length,
    expenseCount: expenses.length,
    figures: projectFigures({
      invoices: invoices.map((i) => ({ ...i, subtotal: i.subtotal.toString(), discountTotal: i.discountTotal.toString(), exchangeRate: i.exchangeRate.toString() })),
      expenses: expenses.map((e) => ({ status: e.status, netAmount: e.netAmount.toString(), exchangeRate: e.exchangeRate.toString() })),
      budgetTry,
    }),
  };
}

const STATUS_ORDER: Record<ProjectStatus, number> = { ACTIVE: 0, PLANNING: 1, ON_HOLD: 2, COMPLETED: 3 };

export type ProjectsSummary = {
  activeCount: number;
  revenueTry: string;
  costTry: string;
  profitTry: string;
  marginPct: number | null;
  overBudgetCount: number;
};

export async function listProjects(actor: Actor): Promise<{ items: ProjectDTO[]; summary: ProjectsSummary }> {
  await authorize(actor, "read");
  const projects = await prisma.project.findMany({
    where: { companyId: actor.companyId },
    include: { contact: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
  });
  const ids = projects.map((p) => p.id);
  const [invoices, expenses] = ids.length
    ? await Promise.all([
        prisma.invoice.findMany({ where: { companyId: actor.companyId, projectId: { in: ids } }, select: invoiceSelect }),
        prisma.expense.findMany({ where: { companyId: actor.companyId, projectId: { in: ids } }, select: expenseSelect }),
      ])
    : [[], []];
  const rates = lazyRates();
  const items: ProjectDTO[] = [];
  for (const p of projects) {
    items.push(
      toDTO(
        p,
        invoices.filter((i) => i.projectId === p.id),
        expenses.filter((e) => e.projectId === p.id),
        await budgetToTry(p, rates),
      ),
    );
  }
  items.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);

  const sum = (pick: (p: ProjectDTO) => string) => items.reduce((acc, p) => acc.plus(pick(p)), new Decimal(0));
  const revenue = sum((p) => p.figures.revenueTry);
  const cost = sum((p) => p.figures.costTry);
  const profit = revenue.minus(cost);
  return {
    items,
    summary: {
      activeCount: items.filter((p) => p.status === "ACTIVE").length,
      revenueTry: revenue.toFixed(2),
      costTry: cost.toFixed(2),
      profitTry: profit.toFixed(2),
      marginPct: revenue.gt(0) ? Math.round(profit.div(revenue).mul(1000).toNumber()) / 10 : null,
      overBudgetCount: items.filter((p) => p.figures.overBudget).length,
    },
  };
}

async function findOwned(actor: Actor, id: string) {
  const p = await prisma.project.findFirst({
    where: { id, companyId: actor.companyId },
    include: { contact: { select: { id: true, name: true } } },
  });
  if (!p) throw new ServiceError("NOT_FOUND", "Proje bulunamadı.");
  return p;
}

export async function getProject(actor: Actor, id: string): Promise<ProjectDetail> {
  await authorize(actor, "read");
  const p = await findOwned(actor, id);
  const [invoices, expenses, proposals] = await Promise.all([
    prisma.invoice.findMany({ where: { companyId: actor.companyId, projectId: p.id }, select: invoiceSelect, orderBy: { issueDate: "desc" } }),
    prisma.expense.findMany({ where: { companyId: actor.companyId, projectId: p.id }, select: expenseSelect, orderBy: { expenseDate: "desc" } }),
    prisma.proposal.findMany({
      where: { companyId: actor.companyId, projectId: p.id },
      select: { id: true, proposalNo: true, title: true, status: true, grandTotal: true, currency: true },
      orderBy: { issueDate: "desc" },
    }),
  ]);
  const dto = toDTO(p, invoices, expenses, await budgetToTry(p, lazyRates()));
  const counted = (i: InvRow) => i.type !== "PROFORMA" && i.status !== "TASLAK" && i.status !== "IPTAL";
  return {
    ...dto,
    invoices: invoices.map((i) => ({
      id: i.id,
      direction: i.direction,
      invoiceNumber: i.invoiceNumber,
      status: i.status,
      type: i.type,
      issueDate: iso(i.issueDate),
      contactName: i.contact.name,
      currency: i.currency,
      netTry: invoiceNetTry({ ...i, subtotal: i.subtotal.toString(), discountTotal: i.discountTotal.toString(), exchangeRate: i.exchangeRate.toString() }).toFixed(2),
      counted: counted(i),
    })),
    expenses: expenses.map((e) => ({
      id: e.id,
      expenseDate: iso(e.expenseDate),
      categoryName: e.category.name,
      description: e.description,
      status: e.status,
      isKkeg: e.isKkeg,
      netTry: expenseNetTry({ netAmount: e.netAmount.toString(), exchangeRate: e.exchangeRate.toString() }).toFixed(2),
      counted: e.status !== "IPTAL",
    })),
    proposals: proposals.map((x) => ({ ...x, grandTotal: toDecimal(x.grandTotal).toFixed(2) })),
  };
}

/** Fatura / gider / teklif formlarındaki "Proje" seçimi (tamamlananlar en sonda). */
export async function listProjectOptions(actor: Actor): Promise<ProjectOption[]> {
  await authorize(actor, "read");
  const rows = await prisma.project.findMany({
    where: { companyId: actor.companyId },
    select: { id: true, name: true, status: true },
    orderBy: { name: "asc" },
  });
  return rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
}

export async function createProject(actor: Actor, input: unknown): Promise<ProjectDetail> {
  await authorize(actor, "write");
  const d = parseOrThrow(projectSchema, input);
  if (d.contactId) {
    const c = await prisma.contact.findFirst({ where: { id: d.contactId, companyId: actor.companyId, deletedAt: null }, select: { id: true } });
    if (!c) throw new ServiceError("NOT_FOUND", "Cari bulunamadı.", { contactId: ["Cari bulunamadı"] });
  }
  try {
    const p = await prisma.project.create({
      data: {
        companyId: actor.companyId,
        contactId: d.contactId,
        name: d.name,
        status: d.status,
        budgetAmount: d.budgetAmount,
        currency: d.currency,
        startDate: d.startDate ? dateOnlyToDate(d.startDate) : null,
        dueDate: d.dueDate ? dateOnlyToDate(d.dueDate) : null,
        notes: d.notes,
        createdById: actor.userId,
      },
      select: { id: true },
    });
    return getProject(actor, p.id);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new ServiceError("CONFLICT", "Bu adla bir proje zaten var.", { name: ["Bu adla bir proje var"] });
    }
    throw e;
  }
}

export async function updateProjectStatus(actor: Actor, id: string, input: unknown): Promise<ProjectDetail> {
  await authorize(actor, "write");
  const { status } = parseOrThrow(projectStatusSchema, input);
  const p = await findOwned(actor, id);
  await prisma.project.update({ where: { id: p.id }, data: { status } });
  return getProject(actor, p.id);
}

/** Projeyi siler; bağlı fatura, gider ve teklifler silinmez, yalnızca proje bağlantıları kalkar. */
export async function deleteProject(actor: Actor, id: string) {
  await authorize(actor, "write");
  const p = await findOwned(actor, id);
  await prisma.project.delete({ where: { id: p.id } });
  return { id: p.id, deleted: true };
}
