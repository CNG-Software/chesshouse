"use client";

// The ONE place sound is made. Wooden piece sounds are synthesised with WebAudio (a short
// filtered noise burst), so there are no audio files and nothing to license. On by default;
// the header toggle mutes it and the choice is remembered. Browsers only allow audio after
// a user gesture, so the AudioContext is created lazily and the first sounds before any
// click are simply skipped.
import { useSyncExternalStore } from "react";

export const SOUND_STORAGE_KEY = "chesshouse.sound";
export type SoundKind = "move" | "capture" | "wrong";

const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function soundOn(): boolean {
    try {
        return localStorage.getItem(SOUND_STORAGE_KEY) !== "off";
    } catch {
        return true;
    }
}

export function setSoundOn(on: boolean): void {
    try {
        localStorage.setItem(SOUND_STORAGE_KEY, on ? "on" : "off");
    } catch {
        // blocked storage: the toggle still applies until reload
    }
    for (const l of listeners) l();
    if (on) play("move");
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => e.key === SOUND_STORAGE_KEY && listener();
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

export function useSoundOn(): boolean {
    return useSyncExternalStore(subscribe, soundOn, () => true);
}

function audio(): AudioContext | null {
    if (typeof window === "undefined" || !("AudioContext" in window)) return null;
    if (!ctx) {
        // Only after a gesture: before one, browsers keep the context suspended anyway.
        if (!navigator.userActivation?.hasBeenActive) return null;
        ctx = new AudioContext();
        noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.12), ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
}

export function play(kind: SoundKind): void {
    if (!soundOn()) return;
    const ac = audio();
    if (!ac || !noise) return;
    const t = ac.currentTime;
    const gain = ac.createGain();
    gain.connect(ac.destination);

    if (kind === "wrong") {
        // A soft, low thud: a short sine drop.
        const osc = ac.createOscillator();
        osc.frequency.setValueAtTime(190, t);
        osc.frequency.exponentialRampToValueAtTime(90, t + 0.12);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.22, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        osc.connect(gain);
        osc.start(t);
        osc.stop(t + 0.18);
        return;
    }

    // Wood on wood: band-passed noise with a very fast decay. A capture is lower and fuller.
    const src = ac.createBufferSource();
    src.buffer = noise;
    const band = ac.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = kind === "capture" ? 1250 : 1900;
    band.Q.value = kind === "capture" ? 1.6 : 2.4;
    const peak = kind === "capture" ? 0.55 : 0.4;
    const decay = kind === "capture" ? 0.085 : 0.055;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(band).connect(gain);
    src.start(t);
    src.stop(t + decay + 0.02);
}

// The right sound for a move in SAN.
export function playMove(san: string): void {
    play(san.includes("x") ? "capture" : "move");
}
