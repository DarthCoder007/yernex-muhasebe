import {
  ClipboardListIcon,
  FileTextIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  ReceiptIcon,
  SettingsIcon,
  UsersIcon,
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
];

export const NAV_FOOTER: NavItem[] = [{ href: "/ayarlar", label: "Ayarlar", icon: SettingsIcon }];
