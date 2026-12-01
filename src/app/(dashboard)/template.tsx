import { PageTransition } from "@/components/motion/motion";

/** Her gezinmede yeniden bağlanır → framer-motion sayfa geçişi (fade + hafif kayma). */
export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
