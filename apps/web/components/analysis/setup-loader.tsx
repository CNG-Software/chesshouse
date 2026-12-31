"use client";

// Loads setup-flow.tsx when it's asked for. A plain dynamic() would hand a failed download (the
// connection dropped, or a deploy took this page's files away) to the nearest error page, and the
// chosen picture with it; here the board stays one tap away.
import { useEffect, useState, type ComponentProps } from "react";
import type { SetupFlow } from "@/components/analysis/setup-flow";
import { Button } from "@/components/ui/button";

type Flow = typeof SetupFlow;

export function SetupLoader(props: ComponentProps<Flow>) {
    const [flow, setFlow] = useState<{ Flow: Flow } | null>(null);
    const [attempt, setAttempt] = useState(1);
    const [failed, setFailed] = useState(0); // the last attempt that did

    useEffect(() => {
        let live = true;
        import("@/components/analysis/setup-flow").then(
            (m) => live && setFlow({ Flow: m.SetupFlow }),
            () => live && setFailed(attempt),
        );
        return () => {
            live = false;
        };
    }, [attempt]);

    if (flow) return <flow.Flow {...props} />;
    if (failed < attempt) {
        return <p className="mt-6 min-h-svh text-muted-foreground">Loading…</p>;
    }
    return (
        <section className="mt-3 sm:mt-6">
            <h2 role="alert" className="max-w-2xl font-display text-2xl leading-tight sm:text-3xl">
                This part of the page couldn’t be loaded. Check your connection and try again.
            </h2>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
                <Button
                    type="button"
                    className="h-11 sm:h-9"
                    onClick={() => setAttempt(attempt + 1)}
                >
                    Try again
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    className="h-11 sm:h-9"
                    onClick={props.onCancel}
                >
                    Cancel
                </Button>
            </div>
        </section>
    );
}
