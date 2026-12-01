"use client";

/**
 * framer-motion yardımcıları. MotionConfig reducedMotion="user": işletim sistemi
 * "hareketi azalt" tercihinde transform animasyonları kapanır (yalnızca opaklık kalır).
 */
import Link from "next/link";
import { MotionConfig, motion, type HTMLMotionProps, type Variants } from "framer-motion";

export { AnimatePresence, LayoutGroup, motion } from "framer-motion";

const EASE_OUT_QUINT = [0.22, 1, 0.36, 1] as const;

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: EASE_OUT_QUINT }}>
      {children}
    </MotionConfig>
  );
}

/** Sayfa geçişi: hafif fade + yukarı kayma (template.tsx her gezinmede yeniden bağlar). */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: EASE_OUT_QUINT }}>
      {children}
    </motion.div>
  );
}

const group: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.02 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE_OUT_QUINT } },
};

/** Kademeli giriş grubu (KPI kartları, vergi takvimi satırları). */
export function StaggerGroup({ as = "div", ...props }: HTMLMotionProps<"div"> & { as?: "div" | "ul" }) {
  const Comp = as === "ul" ? motion.ul : motion.div;
  return <Comp variants={group} initial="hidden" animate="show" {...(props as object)} />;
}

export function StaggerItem({ as = "div", ...props }: HTMLMotionProps<"div"> & { as?: "div" | "li" }) {
  const Comp = as === "li" ? motion.li : motion.div;
  return <Comp variants={item} {...(props as object)} />;
}

/** Dock / buton basma geri bildirimi. */
export const TAP = { scale: 0.98 } as const;
export const MotionLink = motion.create(Link);
