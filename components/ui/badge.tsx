import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        success: "bg-success/12 text-success before:size-1.5 before:rounded-full before:bg-current",
        warning: "bg-warning/12 text-warning before:size-1.5 before:rounded-full before:bg-current",
        destructive: "bg-destructive/10 text-destructive before:size-1.5 before:rounded-full before:bg-current",
        info: "bg-info/12 text-info before:size-1.5 before:rounded-full before:bg-current",
        outline: "border bg-card text-muted-foreground",
      },
    },
    defaultVariants: { variant: "secondary" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
