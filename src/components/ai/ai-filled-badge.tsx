import { SparklesIcon } from "lucide-react";

/** AI tarafından ön doldurulmuş formların başlığındaki rozet. */
export function AiFilledBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/10 px-2 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-violet-500/20 dark:text-violet-300">
      <SparklesIcon className="size-3" /> YERNEX AI doldurdu
    </span>
  );
}
