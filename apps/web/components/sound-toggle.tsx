"use client";

import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setSoundOn, useSoundOn } from "@/lib/sound";

export function SoundToggle() {
    const on = useSoundOn();
    const label = on ? "Sound on" : "Sound off";
    return (
        <Button
            variant="ghost"
            size="icon-sm"
            className="max-sm:size-11"
            aria-label={label}
            aria-pressed={on}
            title={label}
            onClick={() => setSoundOn(!on)}
        >
            {on ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
        </Button>
    );
}
