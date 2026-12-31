"use client";

// From a picture or a position to one the analysis board can start from: the picture is read, the
// user places the board's corners if that's needed, and always checks the position before it's
// used. "Set up a position" is the last step alone. The picture lives in memory for as long as
// this is on the page (lib/scan.ts).
import { useEffect, useId, useRef, useState } from "react";
import type { Quad } from "@chesshouse/scan";
import { CornerPicker } from "@/components/analysis/corner-picker";
import { WholePicture } from "@/components/analysis/picture-canvas";
import { PositionEditor, type Beside } from "@/components/analysis/position-editor";
import { ScanButton } from "@/components/analysis/scan-button";
import { SoftButton } from "@/components/games/soft-button";
import { Button } from "@/components/ui/button";
import { cornersOf, isBoardShaped, keptInside } from "@/lib/corners";
import { draftOfFen, draftOfRead, emptyDraft, type Draft } from "@/lib/position-edit";
import { FAULT_TEXT, ScanError, openScan, type Fault, type Scan } from "@/lib/scan";
import { cn } from "@/lib/utils";

export type SetupStart =
    | { kind: "picture"; file: File }
    // The position on the board, and the side at its bottom (White's when left out).
    | { kind: "setup"; fen: string; orientation?: "white" | "black" };

type Done = {
    onUse: (fen: string, orientation: "white" | "black") => void;
    onCancel: () => void;
};

export function SetupFlow({ start, ...done }: { start: SetupStart } & Done) {
    // Another file, chosen after one that couldn't be opened.
    const [other, setOther] = useState<{ file: File; id: number } | null>(null);
    if (start.kind === "setup") return <ByHand start={start} {...done} />;
    return (
        <FromPicture
            key={other?.id ?? 0}
            file={other?.file ?? start.file}
            onPicture={(file) => setOther((o) => ({ file, id: (o?.id ?? 0) + 1 }))}
            {...done}
        />
    );
}

function ByHand({ start, ...done }: { start: SetupStart & { kind: "setup" } } & Done) {
    const [draft, setDraft] = useState(() => draftOfFen(start.fen, start.orientation));
    const heading = useFocused("setup");
    return (
        <PositionEditor
            draft={draft}
            onChange={setDraft}
            beside={null}
            heading={heading}
            {...done}
        />
    );
}

type Step = "reading" | "check" | "corners" | Fault;

function FromPicture({
    file,
    onPicture,
    onUse,
    onCancel,
}: { file: File; onPicture: (file: File) => void } & Done) {
    const [step, setStep] = useState<Step>("reading");
    const [picture, setPicture] = useState<HTMLCanvasElement | null>(null);
    // The four handles, wherever the user has put them (lib/corners.ts puts them in order).
    const [handles, setHandles] = useState<Quad | null>(null);
    const reasonId = useId();
    const [found, setFound] = useState(true);
    // The position being checked, kept while the corners are adjusted.
    const [checking, setChecking] = useState<{ draft: Draft; beside: Beside } | null>(null);
    const scan = useRef<Scan | null>(null);
    const heading = useFocused(step);

    async function read(from: Scan, at?: Quad) {
        setStep("reading");
        try {
            const canvas = await from.picture();
            if (scan.current !== from) return;
            setPicture(canvas);
            const result = await from.read(at);
            if (!result || scan.current !== from) return;
            const { read, flat } = result;
            setFound(read.found);
            setHandles(keptInside(read.corners, canvas));
            if (read.found && flat) {
                setChecking({ draft: draftOfRead(read), beside: { kind: "read", flat } });
                setStep("check");
            } else setStep("corners");
        } catch (e) {
            if (scan.current === from) setStep(e instanceof ScanError ? e.fault : "failed");
        }
    }

    useEffect(() => {
        const opened = openScan(file);
        scan.current = opened;
        void read(opened);
        return () => {
            scan.current = null;
            opened.close();
        };
        // `read` only uses its arguments, refs and state setters.
    }, [file]);

    function byHand() {
        if (!picture) return;
        const whole: Beside = { kind: "whole", image: picture };
        setChecking((c) => c ?? { draft: emptyDraft(), beside: whole });
        setStep("check");
    }

    const readAgain = () =>
        scan.current && void read(scan.current, handles ? cornersOf(handles) : undefined);
    const cancel = (
        <Button type="button" variant="ghost" className="h-11 sm:h-9" onClick={onCancel}>
            Cancel
        </Button>
    );

    if (step === "check" && checking) {
        return (
            <PositionEditor
                draft={checking.draft}
                onChange={(draft) => setChecking({ ...checking, draft })}
                beside={checking.beside}
                heading={heading}
                onCorners={handles ? () => setStep("corners") : undefined}
                onUse={onUse}
                onCancel={onCancel}
            />
        );
    }

    if (step === "corners" && picture && handles) {
        const ready = isBoardShaped(handles);
        return (
            <section className="mt-3 sm:mt-6">
                <Heading ref={heading}>
                    {found ? "Adjust the corners" : "No board found in this picture."}
                </Heading>
                <p className="mb-5 mt-1 text-muted-foreground">Drag the corners onto the board.</p>
                <CornerPicker picture={picture} points={handles} onChange={setHandles} />
                <Actions>
                    <SoftButton
                        off={!ready}
                        aria-describedby={reasonId}
                        className="h-11 sm:h-9"
                        onClick={readAgain}
                    >
                        Read the board
                    </SoftButton>
                    <p
                        id={reasonId}
                        role="status"
                        className="text-sm text-muted-foreground empty:hidden max-sm:order-last max-sm:basis-full max-sm:text-center"
                    >
                        {!ready && "Put one corner on each corner of the board."}
                    </p>
                    {checking ? (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11 sm:h-9"
                            onClick={() => setStep("check")}
                        >
                            Back to the position
                        </Button>
                    ) : (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11 sm:h-9"
                            onClick={byHand}
                        >
                            Set it up by hand
                        </Button>
                    )}
                    {cancel}
                </Actions>
            </section>
        );
    }

    if (step === "unreadable") {
        return (
            <section className="mt-3 sm:mt-6">
                <Heading ref={heading}>{FAULT_TEXT.unreadable}</Heading>
                <Actions start>
                    <ScanButton onPicture={onPicture} />
                    {cancel}
                </Actions>
            </section>
        );
    }

    if (step === "download" || step === "outdated" || step === "failed") {
        return (
            <section className="mt-3 sm:mt-6">
                <Heading ref={heading}>{FAULT_TEXT[step]}</Heading>
                <Actions start>
                    {step === "outdated" ? (
                        <Button
                            type="button"
                            className="h-11 sm:h-9"
                            onClick={() => location.reload()}
                        >
                            Reload the page
                        </Button>
                    ) : (
                        <Button type="button" className="h-11 sm:h-9" onClick={readAgain}>
                            Try again
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11 sm:h-9"
                        onClick={byHand}
                    >
                        Set it up by hand
                    </Button>
                    {cancel}
                </Actions>
            </section>
        );
    }

    return (
        <section className="mt-3 sm:mt-6">
            {/* The words lie over the picture, and stay in place (with the focus) as it appears. */}
            <div className="grid min-h-56 items-center *:[grid-area:1/1]">
                {picture && (
                    <WholePicture image={picture} label="Your picture">
                        <div className="absolute inset-0 rounded-sm bg-overlay" />
                    </WholePicture>
                )}
                <div className="z-10 justify-self-center rounded-lg border bg-popover px-5 py-3 text-popover-foreground">
                    <Heading ref={heading}>Reading the diagram…</Heading>
                </div>
            </div>
            <Actions>{cancel}</Actions>
        </section>
    );
}

// Each step takes the focus at its heading, so the keyboard and a screen reader go on from there.
function useFocused(step: string) {
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        window.scrollTo(0, 0);
        heading.current?.focus({ preventScroll: true });
    }, [step]);
    return heading;
}

function Heading({
    ref,
    children,
}: {
    ref: React.Ref<HTMLHeadingElement>;
    children: React.ReactNode;
}) {
    return (
        <h2
            ref={ref}
            tabIndex={-1}
            className="max-w-2xl font-display text-2xl leading-tight outline-none sm:text-3xl"
        >
            {children}
        </h2>
    );
}

// Under a picture the buttons are centred; under words alone they start at the left from lg.
function Actions({ start = false, children }: { start?: boolean; children: React.ReactNode }) {
    return (
        <div
            className={cn(
                "mt-6 flex flex-wrap items-center justify-center gap-2",
                start && "lg:justify-start",
            )}
        >
            {children}
        </div>
    );
}
