"use client";

// Draws a picture that is only in memory (lib/scan.ts): the photo, or the diagram straightened.
import { useEffect, useRef } from "react";

export function PictureCanvas({
    image,
    label,
    className,
}: {
    image: HTMLCanvasElement | ImageData;
    label: string;
    className?: string;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const ctx = ref.current?.getContext("2d");
        if (!ctx || !image.width) return;
        if (image instanceof ImageData) ctx.putImageData(image, 0, 0);
        else ctx.drawImage(image, 0, 0);
    }, [image]);
    return (
        <canvas
            ref={ref}
            role="img"
            aria-label={label}
            width={image.width}
            height={image.height}
            className={className}
        />
    );
}

// The whole picture as large as fits under the heading and above the buttons, with room at its
// sides for the corner handles. `children` lie over it.
export function WholePicture({
    image,
    label,
    children,
    ref,
}: {
    image: HTMLCanvasElement;
    label: string;
    children?: React.ReactNode;
    ref?: React.Ref<HTMLDivElement>;
}) {
    const height = "max(14rem, 100svh - var(--bottom-nav, 0px) - 20rem)";
    return (
        <div className="px-2 sm:px-0">
            <div
                ref={ref}
                className="relative mx-auto"
                style={{
                    aspectRatio: `${image.width} / ${image.height}`,
                    width: `min(100%, 48rem, (${height}) * ${image.width / image.height})`,
                }}
            >
                <PictureCanvas
                    image={image}
                    label={label}
                    className="absolute inset-0 size-full rounded-sm"
                />
                {children}
            </div>
        </div>
    );
}
