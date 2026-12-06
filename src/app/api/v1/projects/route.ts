import { readBody, withActor } from "@/lib/api/handler";
import { createProject, listProjects } from "@/services/project.service";

/** GET /api/v1/projects — projeler + gelir / maliyet / net kâr / kâr marjı özeti. */
export async function GET() {
  return withActor((actor) => listProjects(actor));
}

/** POST /api/v1/projects — `{ name, contactId?, status?, budgetAmount?, currency?, startDate?, dueDate?, notes? }` */
export async function POST(req: Request) {
  return withActor(async (actor) => createProject(actor, (await readBody(req)).body), { status: 201 });
}
