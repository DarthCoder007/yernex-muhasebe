import { SparklesIcon } from "lucide-react";

/** AI tarafından ön doldurulmuş formların başlığındaki rozet. */
export function AiFilledBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300">
      <SparklesIcon className="size-3" /> YERNEX AI doldurdu
    </span>
  );
}
