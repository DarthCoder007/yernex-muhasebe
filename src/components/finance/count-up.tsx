"use client";

import { useEffect, useRef } from "react";

const NUM_RX = /-?\d{1,3}(?:\.\d{3})*(?:,\d+)?|-?\d+(?:,\d+)?/;

/**
 * KPI değerleri için canlı sayı artışı (count-up).
 *
 * - Sunucu HTML'i ve animasyonun son karesi, prop olarak gelen biçimli metnin AYNISIDIR
 *   (örn. "₺50.000,00"); ara kareler yalnızca görseldir, hiçbir hesapta kullanılmaz.
 *   Bu yüzden para kuralı (Float yok) ve E2E/HTML kontrolleri etkilenmez.
 * - Sayısal kısım bulunamazsa ("Sürdürülebilir / Kârlı") düz metin gösterilir.
 * - prefers-reduced-motion'da animasyon yapılmaz.
 * - React'in metin düğümü korunur (nodeValue güncellenir), uzlaştırma bozulmaz.
 */
export function CountUp({ value, duration = 900 }: { value: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const node = ref.current?.firstChild;
    const match = NUM_RX.exec(value);
    if (!node || node.nodeType !== Node.TEXT_NODE || !match) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const raw = match[0];
    const decimals = raw.includes(",") ? raw.split(",")[1].length : 0;
    const target = Number(raw.replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(target) || target === 0) return;

    const fmt = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const head = value.slice(0, match.index);
    const tail = value.slice(match.index + raw.length);
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 4); // easeOutQuart
      node.nodeValue = t < 1 ? head + fmt.format(target * eased) + tail : value;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      node.nodeValue = value;
    };
  }, [value, duration]);

  return <span ref={ref}>{value}</span>;
}
