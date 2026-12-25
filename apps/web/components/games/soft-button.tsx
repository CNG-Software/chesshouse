"use client";

// A button that can switch itself off while it has the keyboard's focus ("End" at the end of the
// game). A disabled button would drop the focus, so it stays focusable: aria-disabled, looking
// disabled, and a press does nothing.
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const SOFT_OFF = "aria-disabled:pointer-events-none aria-disabled:opacity-50";

export function SoftButton({
    off,
    onClick,
    className,
    ...props
}: Omit<React.ComponentProps<typeof Button>, "disabled" | "asChild"> & { off: boolean }) {
    return (
        <Button
            type="button"
            {...props}
            aria-disabled={off || undefined}
            onClick={off ? undefined : onClick}
            className={cn(SOFT_OFF, className)}
        />
    );
}
