"use client";

/**
 * YERNEX AI → form köprüsü (paylaşılan istemci deposu).
 *
 * Asistan (veya hızlı aksiyon dock'u) bir form aksiyonu kuyruğa koyar ve hedef sayfaya
 * yönlendirir; o sayfadaki form/dialog bileşeni aksiyonu `usePendingPrefill` ile görür,
 * kendini açar ve alanları doldurur, ardından `consumePrefill` ile kuyruğu boşaltır.
 * URL'yi kirletmez; sayfa yenilenince tekrar açılmaz. Sahipsiz kalan aksiyon 15 sn sonra
 * yok sayılır (ör. hedef sayfada form yoksa daha sonra beklenmedik açılmasın).
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import type { AiFormAction } from "./types";

type Kind = AiFormAction["kind"];
type PrefillOf = { [A in AiFormAction as A["kind"]]: A["prefill"] };
export type PendingPrefill = { id: number; at: number; action: AiFormAction };

const TTL_MS = 15_000;
let pending: PendingPrefill | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function queuePrefill(action: AiFormAction) {
  const id = ++seq;
  pending = { id, at: Date.now(), action };
  emit();
  setTimeout(() => consumePrefill(id), TTL_MS);
}

export function consumePrefill(id: number) {
  if (pending?.id === id) {
    pending = null;
    emit();
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const getSnapshot = () => pending;
const getServerSnapshot = () => null;

/** `kind` null ise (ör. düzenleme dialog'u) hiçbir şey tüketmez. */
export function usePendingPrefill(kind: Kind | null): PendingPrefill | null {
  const p = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return p && kind && p.action.kind === kind ? p : null;
}

/**
 * Form/dialog tarafı: bekleyen aksiyonu bir kez `onAdopt` ile benimser (render sırasında,
 * React'in "önceki değere göre state güncelleme" deseni) ve ardından kuyruğu boşaltır.
 */
export function useAiPrefill<K extends Kind>(
  kind: K | null,
  onAdopt: (prefill: PrefillOf[K]) => void,
) {
  const p = usePendingPrefill(kind);
  const [seen, setSeen] = useState<number | null>(null);
  if (p && p.id !== seen) {
    setSeen(p.id);
    onAdopt(p.action.prefill as PrefillOf[K]);
  }
  useEffect(() => {
    if (p) consumePrefill(p.id);
  }, [p]);
}
