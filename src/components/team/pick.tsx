"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Basit seçim kutusu (ekip & simülatör formları). */
export function Pick<T extends string>({ items, value, onChange, label, id }: { items: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; id?: string }) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v && onChange(v as T)}>
      <SelectTrigger id={id} className="h-10 w-full" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
