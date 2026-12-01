import { searchParamsOf, withActor } from "@/lib/api/handler";
import { createContact, listContacts } from "@/services/contact.service";

/** GET /api/v1/contacts?type=MUSTERI|TEDARIKCI&q=&page=&pageSize= → { data: { items, total, page, pageSize, pageCount } } */
export async function GET(req: Request) {
  return withActor((actor) => listContacts(actor, searchParamsOf(req)));
}

/** POST /api/v1/contacts → yeni cari kart */
export async function POST(req: Request) {
  return withActor(async (actor) => createContact(actor, await req.json()), { status: 201 });
}
