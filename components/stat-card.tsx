import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatTone = "lagoon" | "coral" | "sun" | "palm" | "plum" | "sky" | "warning";

// Icon chip colours per tone. Text never sits on these chips, so contrast only matters for the icon.
const tones: Record<StatTone, { chip: string; bar: string }> = {
  lagoon: { chip: "bg-primary/10 text-primary", bar: "from-primary to-sky" },
  coral: { chip: "bg-accent/10 text-accent", bar: "from-accent to-sun" },
  sun: { chip: "bg-sun/25 text-warning", bar: "from-sun to-accent" },
  palm: { chip: "bg-success/10 text-success", bar: "from-success to-primary" },
  plum: { chip: "bg-plum/10 text-plum", bar: "from-plum to-accent" },
  sky: { chip: "bg-info/10 text-info", bar: "from-info to-sky" },
  warning: { chip: "bg-warning/12 text-warning", bar: "from-warning to-accent" },
};

/**
 * One number with its label. The label and value share a parent so a label's grandparent always
 * contains its value (the browser tests rely on this).
 */
export function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = "lagoon",
  size = "default",
  className,
}: {
  label: string;
  value: string;
  detail?: string;
  icon?: LucideIcon;
  tone?: StatTone;
  size?: "default" | "lg";
  className?: string;
}) {
  const style = tones[tone];
  return (
    <div className={cn("relative overflow-hidden rounded-2xl border bg-card p-5 shadow-soft", tone === "warning" && "border-warning/40", className)}>
      <span className={cn("absolute inset-x-0 top-0 h-1 bg-linear-to-r", style.bar)} aria-hidden="true" />
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-semibold text-muted-foreground">{label}</p>
          {Icon ? (
            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", style.chip)} aria-hidden="true">
              <Icon className="size-[1.125rem]" />
            </span>
          ) : null}
        </div>
        <p className={cn("font-display font-extrabold tabular-nums tracking-tight text-foreground", size === "lg" ? "text-4xl" : "text-3xl")}>{value}</p>
        {detail ? <p className="text-xs leading-relaxed text-muted-foreground">{detail}</p> : null}
      </div>
    </div>
  );
}
