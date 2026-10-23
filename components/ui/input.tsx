import * as React from "react";
import { cn } from "@/lib/utils";

/** Shared field styling so inputs, selects and text areas look and focus the same way. */
export const fieldClass =
  "w-full rounded-xl border border-input bg-card px-3.5 text-base shadow-sm transition-colors placeholder:text-muted-foreground/80 hover:border-primary/40 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive/60";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          fieldClass,
          "flex h-11 py-2 file:border-0 file:bg-transparent file:text-sm file:font-medium",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

const Select = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(
  ({ className, ...props }, ref) => (
    <select ref={ref} className={cn(fieldClass, "h-11 cursor-pointer pr-9 text-sm", className)} {...props} />
  ),
);
Select.displayName = "Select";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => (
    <textarea ref={ref} className={cn(fieldClass, "min-h-32 py-2.5", className)} {...props} />
  ),
);
Textarea.displayName = "Textarea";

export { Input, Select, Textarea };
