import {
  BriefcaseBusinessIcon,
  CalendarClockIcon,
  FileSignatureIcon,
  FolderLockIcon,
  ClipboardListIcon,
  EyeIcon,
  FileTextIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  ReceiptIcon,
  SettingsIcon,
  ShieldAlertIcon,
  TargetIcon,
  TelescopeIcon,
  UsersIcon,
  UsersRoundIcon,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV_MAIN: NavItem[] = [
  { href: "/", label: "Genel Bakış", icon: LayoutDashboardIcon },
  { href: "/satislar", label: "Satışlar & Faturalar", icon: FileTextIcon },
  { href: "/giderler", label: "Giderler & Fişler", icon: ReceiptIcon },
  { href: "/cariler", label: "Cari Hesaplar", icon: UsersIcon },
  { href: "/kasa-banka", label: "Kasa & Banka", icon: LandmarkIcon },
  { href: "/raporlar", label: "Mali Müşavir Raporları", icon: ClipboardListIcon },
  { href: "/vergi-takvimi", label: "Vergi Takvimi", icon: CalendarClockIcon },
];

/** V3.0 iş & operasyon modülleri (CRM teklifleri, proje kârlılığı, evrak kasası, ekip & personel maliyeti). */
export const NAV_OPS_TITLE = "İş & Operasyon";
export const NAV_OPS: NavItem[] = [
  { href: "/teklifler", label: "Teklifler (CRM)", icon: FileSignatureIcon },
  { href: "/projeler", label: "Projeler", icon: BriefcaseBusinessIcon },
  { href: "/evrak-kasasi", label: "Evrak Kasası", icon: FolderLockIcon },
  { href: "/ekip", label: "Ekip & Maliyet", icon: UsersRoundIcon },
];

/** V2.1 karar destek modülleri — menüde muhasebe modüllerinden ayrı bir grup olarak gösterilir. */
export const NAV_STRATEGY_TITLE = "Strateji & Karar Destek";
export const NAV_STRATEGY: NavItem[] = [
  { href: "/pazar-analizi", label: "Pazar Analizi", icon: TelescopeIcon },
  { href: "/risk-raporlari", label: "Risk Raporları", icon: ShieldAlertIcon },
  { href: "/simulasyon", label: "Hedefler & Simülatör", icon: TargetIcon },
];

export const NAV_FOOTER: NavItem[] = [{ href: "/ayarlar", label: "Ayarlar", icon: SettingsIcon }];

/** Yalnızca süper adminlere gösterilir (sunucu tarafında ayrıca 403 ile korunur). */
export const NAV_ADMIN: NavItem[] = [{ href: "/admin", label: "Sistem Yönetimi (Üstün Göz)", icon: EyeIcon }];
