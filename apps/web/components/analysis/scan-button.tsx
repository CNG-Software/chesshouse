"use client";

// Choosing a picture of a diagram: the button, and pasting or dropping one anywhere on the page.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ImageUp } from "lucide-react";
import { Button } from "@/components/ui/button";

const TOUCH = "(pointer: coarse)";
function onTouchChange(notify: () => void) {
    const mq = window.matchMedia(TOUCH);
    mq.addEventListener("change", notify);
    return () => mq.removeEventListener("change", notify);
}
const isTouch = () => window.matchMedia(TOUCH).matches;

// The button and, on a row of its own in the caller's wrapping row, the line about the picture.
export function ScanButton({ onPicture }: { onPicture: (file: File) => void }) {
    const input = useRef<HTMLInputElement>(null);
    const touch = useSyncExternalStore(onTouchChange, isTouch, () => false);
    return (
        <>
            {/* No `capture`: phones then offer both the camera and the photo library. */}
            <input
                ref={input}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = ""; // the same file can be chosen again
                    if (file) onPicture(file);
                }}
            />
            <Button
                type="button"
                className="h-11 flex-1 sm:h-9 sm:flex-none"
                onClick={() => input.current?.click()}
            >
                <ImageUp aria-hidden /> {touch ? "Scan a diagram" : "Upload an image"}
            </Button>
            <p className="order-last basis-full text-xs text-muted-foreground max-lg:text-center">
                The picture stays on this device and isn&rsquo;t saved.
            </p>
        </>
    );
}

const DRAG_ENDS = 600; // ms without a dragover (browsers send one at least every 550)

// Pictures pasted or dropped anywhere on the page. True while a file is dragged over it.
export function useDroppedPicture(onPicture: (file: File) => void): boolean {
    const [over, setOver] = useState(false);
    const handler = useRef(onPicture);
    useEffect(() => {
        handler.current = onPicture;
    });

    useEffect(() => {
        // dragleave fires for every element crossed, so the end of a drag is dragover going quiet.
        let quiet: ReturnType<typeof setTimeout> | undefined;
        function end() {
            clearTimeout(quiet);
            setOver(false);
        }
        function onDragOver(e: DragEvent) {
            if (!e.dataTransfer?.types.includes("Files")) return;
            e.preventDefault(); // allows the drop
            e.dataTransfer.dropEffect = "copy";
            clearTimeout(quiet);
            quiet = setTimeout(end, DRAG_ENDS);
            setOver(true);
        }
        function onDrop(e: DragEvent) {
            if (!e.dataTransfer?.types.includes("Files")) return;
            e.preventDefault(); // the browser would open the file instead of this page
            end();
            const files = [...e.dataTransfer.files];
            // With no picture among them, the reader says what's wrong with the first.
            const file = files.find(isPicture) ?? files[0];
            if (file) handler.current(file);
        }
        function onPaste(e: ClipboardEvent) {
            const into = e.target;
            if (
                into instanceof HTMLElement &&
                (into.isContentEditable || into.closest("input, textarea, select"))
            ) {
                return;
            }
            const file = [...(e.clipboardData?.files ?? [])].find(isPicture);
            if (!file) return;
            e.preventDefault();
            handler.current(file);
        }
        document.addEventListener("dragover", onDragOver);
        document.addEventListener("drop", onDrop);
        document.addEventListener("paste", onPaste);
        return () => {
            clearTimeout(quiet);
            document.removeEventListener("dragover", onDragOver);
            document.removeEventListener("drop", onDrop);
            document.removeEventListener("paste", onPaste);
        };
    }, []);

    return over;
}

const isPicture = (file: File) => file.type.startsWith("image/");
