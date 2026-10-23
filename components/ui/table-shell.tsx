import type { ReactNode } from "react";

/**
 * Rounded, scrollable wrapper for data tables. Header, row and cell styling is applied here so every
 * table in the app looks the same; pages only write the cells.
 */
export function TableShell({ children, minWidth = "32rem" }: { children: ReactNode; minWidth?: string }) {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card shadow-soft">
      <table
        className="w-full text-left text-sm [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-secondary/40 [&_thead]:bg-muted/80 [&_thead_th]:whitespace-nowrap [&_thead_th]:text-xs [&_thead_th]:font-semibold [&_thead_th]:uppercase [&_thead_th]:tracking-wide [&_thead_th]:text-muted-foreground"
        style={{ minWidth }}
      >
        {children}
      </table>
    </div>
  );
}
