"use client";

// Starts the service worker and keeps the learner's starred openings saved for offline use
// (lib/pwa.ts). Renders nothing. Imports no lesson data: the worker fetches the lines itself.
import { useEffect } from "react";
import { repertoireSlugs, useProgress } from "@/lib/progress";
import { cacheOpenings, registerServiceWorker } from "@/lib/pwa";

export function PwaRegister() {
    const progress = useProgress();
    // A string, so the effect runs when the starred set changes, not on every progress write.
    const starred = repertoireSlugs(progress).sort().join(",");

    useEffect(() => {
        registerServiceWorker();
    }, []);

    useEffect(() => {
        if (starred) cacheOpenings(starred.split(","));
    }, [starred]);

    return null;
}
