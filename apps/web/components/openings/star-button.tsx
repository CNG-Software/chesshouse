"use client";

// Stars an opening into (or out of) the learner's own repertoire. Saved like progress:
// in the browser, and synced to the account when signed in (lib/progress.ts).
import { useState } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inRepertoire, toggleRepertoire, useProgress } from "@/lib/progress";
import { cn } from "@/lib/utils";

export function StarButton({
    slug,
    name,
    labelled = false,
    className,
}: {
    slug: string;
    name: string;
    labelled?: boolean; // show the words, not just the star
    className?: string;
}) {
    const progress = useProgress();
    const on = inRepertoire(progress, slug);
    const [said, setSaid] = useState("");

    function toggle() {
        toggleRepertoire(slug);
        setSaid(on ? `Removed ${name} from your repertoire.` : `Added ${name} to your repertoire.`);
    }

    const icon = (
        <Star
            aria-hidden
            className={cn("transition-colors", on ? "fill-primary text-primary" : "")}
        />
    );
    return (
        <>
            {labelled ? (
                <Button
                    type="button"
                    variant={on ? "secondary" : "outline"}
                    size="sm"
                    aria-pressed={on}
                    onClick={toggle}
                    className={className}
                >
                    {icon}
                    {on ? "In my repertoire" : "Add to my repertoire"}
                </Button>
            ) : (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-pressed={on}
                    aria-label={`${name} in my repertoire`}
                    title={on ? "Remove from my repertoire" : "Add to my repertoire"}
                    onClick={toggle}
                    className={cn(on ? "" : "text-muted-foreground", className)}
                >
                    {icon}
                </Button>
            )}
            <span className="sr-only" aria-live="polite">
                {said}
            </span>
        </>
    );
}
