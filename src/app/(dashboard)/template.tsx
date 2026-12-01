/** Her gezinmede yeniden bağlanır → sayfa geçiş animasyonu (yx-page, 160 ms). */
export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return <div className="yx-page">{children}</div>;
}
