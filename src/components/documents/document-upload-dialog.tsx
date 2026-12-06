"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FolderUpIcon, Loader2Icon, PaperclipIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABEL, type DocumentCategory } from "@/lib/documents/expiry";
import type { ContactOption } from "@/services/contact.service";

const NONE = "__none__";
const MAX_FILE = 10 * 1024 * 1024;
const CATEGORY_ITEMS = DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: DOCUMENT_CATEGORY_LABEL[c] }));

type ApiError = { error?: { message?: string; fieldErrors?: Record<string, string[]> } };

export function DocumentUploadDialog({ contacts }: { contacts: ContactOption[] }) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setFormKey((k) => k + 1);
      }}
    >
      <DialogTrigger render={<Button className="h-9" />}>
        <FolderUpIcon /> Evrak Yükle
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Evrak / Sözleşme Yükle</DialogTitle>
          <DialogDescription>Bitiş tarihi girilen evraklar 30 gün kala bildirim zilinde ve YERNEX AI&apos;da hatırlatılır.</DialogDescription>
        </DialogHeader>
        <UploadForm key={formKey} contacts={contacts} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function UploadForm({ contacts, onDone }: { contacts: ContactOption[]; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const fe = (k: string) => fieldErrors[k]?.[0];

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("MUSTERI_SOZLESMESI");
  const [contactId, setContactId] = useState(NONE);
  const [issueDate, setIssueDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [notes, setNotes] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const contactItems = [{ value: NONE, label: "İlgili cari yok" }, ...contacts.map((c) => ({ value: c.id, label: c.name }))];

  const pickFile = (f: File | null) => {
    setFieldErrors((e) => ({ ...e, file: [] }));
    if (f && f.size > MAX_FILE) {
      setFieldErrors((e) => ({ ...e, file: ["Dosya en fazla 10 MB olabilir"] }));
      if (fileRef.current) fileRef.current.value = "";
      setFile(null);
      return;
    }
    setFile(f);
    if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "").slice(0, 200));
  };

  const submit = () =>
    start(async () => {
      setError(undefined);
      const fd = new FormData();
      const fields = { title, category, contactId: contactId === NONE ? "" : contactId, issueDate, expiryDate, notes, fileUrl: file ? "" : fileUrl };
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      if (file) fd.set("file", file);
      try {
        const res = await fetch("/api/v1/documents", { method: "POST", body: fd });
        if (res.ok) {
          toast.success("Evrak kaydedildi");
          onDone();
          router.refresh();
          return;
        }
        const body = (await res.json().catch(() => ({}))) as ApiError;
        setError(body.error?.message ?? "Evrak kaydedilemedi.");
        setFieldErrors(body.error?.fieldErrors ?? {});
      } catch {
        setError("Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.");
      }
    });

  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FormAlert message={error} />

      <Field label="Dosya (PDF, JPG, PNG, WEBP · en fazla 10 MB)" htmlFor="doc-file" error={fe("file")}>
        <label
          htmlFor="doc-file"
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-dashed px-3 py-2.5 text-sm transition-colors hover:bg-muted/50"
        >
          <PaperclipIcon className="size-4 text-muted-foreground" />
          <span className="truncate">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "Dosya seçin…"}</span>
        </label>
        <input
          ref={fileRef}
          id="doc-file"
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        />
      </Field>
      {!file && (
        <Field label="veya bağlantı (https)" htmlFor="doc-url" error={fe("fileUrl")}>
          <Input id="doc-url" value={fileUrl} onChange={(e) => setFileUrl(e.target.value)} placeholder="https://drive.example.com/sozlesme.pdf" className="h-10" />
        </Field>
      )}

      <Field label="Evrak adı" htmlFor="doc-title" error={fe("title")}>
        <Input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Örn. Ofis kira sözleşmesi 2026" className="h-10" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kategori" error={fe("category")}>
          <Select items={CATEGORY_ITEMS} value={category} onValueChange={(v) => v && setCategory(v as DocumentCategory)}>
            <SelectTrigger className="h-10 w-full" aria-label="Kategori">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORY_ITEMS.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="İlgili cari (opsiyonel)" error={fe("contactId")}>
          <Select items={contactItems} value={contactId} onValueChange={(v) => v && setContactId(v as string)}>
            <SelectTrigger className="h-10 w-full" aria-label="İlgili cari">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {contactItems.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Düzenleme tarihi" htmlFor="doc-issue" error={fe("issueDate")}>
          <Input id="doc-issue" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="h-10" />
        </Field>
        <Field label="Bitiş tarihi" htmlFor="doc-expiry" error={fe("expiryDate")} hint="Boşsa süresiz">
          <Input id="doc-expiry" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="h-10" />
        </Field>
      </div>
      <Field label="Notlar (opsiyonel)" htmlFor="doc-notes" error={fe("notes")}>
        <Textarea id="doc-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} className="resize-none" />
      </Field>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}
