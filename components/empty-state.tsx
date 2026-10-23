import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";

export function EmptyState({ title, children, icon: Icon = Inbox }: { title: string; children?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="rounded-2xl border border-dashed border-input bg-card/70 px-6 py-10 text-center">
      <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-secondary text-primary" aria-hidden="true">
        <Icon className="size-6" />
      </span>
      <p className="font-display text-lg font-bold text-foreground">{title}</p>
      {children ? <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</p> : null}
    </div>
  );
}
