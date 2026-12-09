"use client";

import { useEffect, useState } from "react";

// The current time, refreshed every 30s. Null during server render and the first client
// render, so due/not-due labels never cause a hydration mismatch.
export function useNow(intervalMs = 30_000): Date | null {
    const [now, setNow] = useState<Date | null>(null);
    useEffect(() => {
        setNow(new Date());
        const id = setInterval(() => setNow(new Date()), intervalMs);
        return () => clearInterval(id);
    }, [intervalMs]);
    return now;
}
