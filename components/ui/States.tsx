import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import { cn } from "@/lib/util/cn";

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-lg border border-dashed border-line px-6 py-14 text-center", className)}>
      <Inbox className="h-6 w-6 text-ink-4" />
      <div className="mt-3 text-[13px] font-medium text-ink-2">{title}</div>
      {description && <div className="mt-1.5 max-w-md text-[12px] leading-relaxed text-ink-4">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-dist/25 bg-dist/[0.06] px-4 py-3.5">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-dist" />
      <div>
        <div className="text-[13px] font-medium text-ink">{title}</div>
        {description && <div className="mt-1 text-[12px] leading-relaxed text-ink-3">{description}</div>}
      </div>
    </div>
  );
}

export function LoadingState({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-ink-4">
      <Loader2 className="h-4 w-4 animate-spin" />
      <span className="text-[12px]">{label}…</span>
    </div>
  );
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-1.5 p-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-8 rounded" />
      ))}
    </div>
  );
}
