import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const alertVariants = cva("flex gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed", {
  variants: {
    variant: {
      info: "border-info/25 bg-info/6 text-foreground",
      success: "border-success/25 bg-success/6 text-foreground",
      warning: "border-warning/30 bg-warning/8 text-foreground",
      destructive: "border-destructive/25 bg-destructive/6 text-destructive",
    },
  },
  defaultVariants: { variant: "info" },
});

const icons = {
  info: { Icon: Info, className: "text-info" },
  success: { Icon: CircleCheck, className: "text-success" },
  warning: { Icon: TriangleAlert, className: "text-warning" },
  destructive: { Icon: CircleAlert, className: "text-destructive" },
} as const;

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {}

/** Errors are announced immediately (role="alert"); other variants politely (role="status"). */
export function Alert({ className, variant, children, ...props }: AlertProps) {
  const { Icon, className: iconClass } = icons[variant ?? "info"];
  return (
    <div
      role={variant === "destructive" ? "alert" : "status"}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      <Icon className={cn("mt-0.5 size-[1.125rem] shrink-0", iconClass)} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-2">{children}</div>
    </div>
  );
}
