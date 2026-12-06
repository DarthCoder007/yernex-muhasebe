"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { MenuIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { BrandLogo } from "@/components/brand";
import { NavLinks, OpsNavHeading, StrategyNavHeading } from "./nav-links";

/** lg altındaki ekranlarda yan menünün yerini alan çekmece; bağlantıya tıklanınca kapanır. */
export function MobileNav({ isSuperAdmin = false }: { isSuperAdmin?: boolean }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const closeOnLink = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a")) setOpen(false);
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="ghost" size="icon" className="lg:hidden" aria-label="Menüyü aç" />}>
        <MenuIcon />
      </SheetTrigger>
      <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-0 text-sidebar-foreground">
        <SheetHeader className="h-16 justify-center border-b px-5">
          <SheetTitle className="sr-only">Ana menü</SheetTitle>
          <BrandLogo />
        </SheetHeader>
        <nav className="space-y-1 px-3 py-4" aria-label="Ana menü" onClickCapture={closeOnLink}>
          <NavLinks group="main" pathname={pathname} />
          <OpsNavHeading />
          <NavLinks group="ops" pathname={pathname} />
          <StrategyNavHeading />
          <div className="space-y-1 rounded-xl border border-sidebar-primary/15 bg-sidebar-primary/[0.04] p-1">
            <NavLinks group="strategy" pathname={pathname} />
          </div>
          <div className="my-3 border-t" />
          <NavLinks group="footer" pathname={pathname} />
          {isSuperAdmin && <NavLinks group="admin" pathname={pathname} />}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
