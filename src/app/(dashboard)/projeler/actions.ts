"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import type { ProjectStatus } from "@/lib/projects/profitability";
import { createProject, deleteProject, updateProjectStatus } from "@/services/project.service";

export async function createProjectAction(payload: unknown): Promise<FormState> {
  const actor = await getActor();
  try {
    const p = await createProject(actor, payload);
    return { success: true, id: p.id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function setProjectStatusAction(id: string, status: ProjectStatus): Promise<FormState> {
  const actor = await getActor();
  try {
    await updateProjectStatus(actor, id, { status });
    return { success: true, id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function deleteProjectAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deleteProject(actor, id);
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}
