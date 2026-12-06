import { describe, expect, it } from "vitest";
import { daysBetween, documentExpiry, expiryLabel, needsExpiryNotice } from "@/lib/documents/expiry";
import { documentSchema } from "@/lib/validations/document";

const today = "2026-12-06";

describe("sözleşme / evrak vade uyarısı", () => {
  it("gün farkı ay ve yıl geçişlerinde doğru", () => {
    expect(daysBetween("2026-12-06", "2027-01-05")).toBe(30);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2); // artık yıl
    expect(daysBetween("2026-12-06", "2026-12-01")).toBe(-5);
  });

  it("30 gün penceresi: bugün dahil yaklaşıyor, 31. gün geçerli, dün dolmuş", () => {
    expect(documentExpiry("2027-01-05", today)).toEqual({ state: "EXPIRING", daysLeft: 30 });
    expect(documentExpiry("2027-01-06", today)).toEqual({ state: "VALID", daysLeft: 31 });
    expect(documentExpiry("2026-12-06", today)).toEqual({ state: "EXPIRING", daysLeft: 0 });
    expect(documentExpiry("2026-12-05", today)).toEqual({ state: "EXPIRED", daysLeft: -1 });
    expect(documentExpiry(null, today)).toEqual({ state: "NONE", daysLeft: null });
  });

  it("bildirim: yaklaşan ve son 30 günde dolan; daha eski veya süresiz değil", () => {
    expect([30, 0, -1, -30].map(needsExpiryNotice)).toEqual([true, true, true, true]);
    expect([31, -31, null].map(needsExpiryNotice)).toEqual([false, false, false]);
  });

  it("etiketler", () => {
    expect(expiryLabel(12)).toBe("12 gün kaldı");
    expect(expiryLabel(0)).toBe("Bugün doluyor");
    expect(expiryLabel(-3)).toBe("3 gün önce doldu");
    expect(expiryLabel(null)).toBe("Süresiz");
  });
});

describe("evrak doğrulama", () => {
  it("kategori zorunlu; bağlantı yalnız https; bitiş düzenlemeden önce olamaz", () => {
    expect(documentSchema.parse({ title: "Kira sözleşmesi", category: "KIRA_KONTRATI", expiryDate: "2027-01-01" })).toMatchObject({
      contactId: null,
      fileUrl: null,
      issueDate: null,
      expiryDate: "2027-01-01",
    });
    expect(documentSchema.safeParse({ title: "Evrak", category: "PASAPORT" }).success).toBe(false);
    expect(documentSchema.safeParse({ title: "Evrak", category: "DIGER", fileUrl: "http://example.com/a.pdf" }).success).toBe(false);
    expect(documentSchema.parse({ title: "Evrak", category: "DIGER", fileUrl: "https://example.com/a.pdf" }).fileUrl).toBe("https://example.com/a.pdf");
    expect(documentSchema.safeParse({ title: "Evrak", category: "DIGER", issueDate: "2026-12-06", expiryDate: "2026-12-01" }).error!.issues[0].path).toEqual(["expiryDate"]);
  });
});
