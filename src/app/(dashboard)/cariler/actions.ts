"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { createContact, deleteContact, updateContact } from "@/services/contact.service";

export async function saveContactAction(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await getActor();
  const { id, ...input } = Object.fromEntries(formData) as Record<string, string>;
  // Kapalı Switch form'a hiç değer göndermez; güncellemede eski değerin kalmaması için açıkça false yaz.
  input.isEInvoiceUser = input.isEInvoiceUser ? "true" : "false";
  try {
    const contact = id ? await updateContact(actor, id, input) : await createContact(actor, input);
    return { success: true, id: contact.id };
  } catch (err) {
    return toFormState(err, formData);
  }
}

export async function deleteContactAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deleteContact(actor, id);
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}
