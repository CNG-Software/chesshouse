"use client";

// The board while a position is checked or set up: any piece on any square, whoever is to move, the
// castling rights and which side is at the bottom. After a read the straightened diagram stands
// beside it, the same way up, and the squares the reader wasn't sure of are marked.
// The rules of editing are in lib/position-edit.ts; board/board.tsx only plays legal moves, so the
// squares are drawn here.
import { useId, useRef, useState } from "react";
import type { Color } from "@chesshouse/shared/chess";
import { PictureCanvas } from "@/components/analysis/picture-canvas";
import { BoardFrame } from "@/components/board/lazy-board";
import { SoftButton } from "@/components/games/soft-button";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { PROBLEM_TEXT } from "@/lib/analysis";
import {
    EMPTY,
    PIECES,
    castlingOf,
    checked,
    cleared,
    flipped,
    fenOfDraft,
    pieceName,
    problemOf,
    setSquare,
    squareName,
    toCheck,
    toggleCastling,
    turnedAround,
    usualStart,
    type Draft,
} from "@/lib/position-edit";
import { cn } from "@/lib/utils";

const CASTLING: Record<string, string> = {
    K: "White castles short",
    Q: "White castles long",
    k: "Black castles short",
    q: "Black castles long",
};

// Below lg the board shrinks so that the picture, the whole board and the pieces fit one phone
// screen. From lg it stands beside the text and leaves room for the pieces under it.
const LAYOUT =
    "mt-3 grid gap-x-14 gap-y-5 sm:mt-6 sm:gap-y-8 lg:grid-cols-[min(34rem,max(22rem,calc(100svh_-_22rem)))_minmax(0,1fr)] lg:grid-rows-[auto_1fr]";
const BOARD_WIDTH =
    "mx-auto w-full max-w-[min(34rem,max(16rem,calc(100svh_-_var(--bottom-nav,0px)_-_22.5rem)))] lg:max-w-none";

// The picture to work from: the read diagram straightened, or the whole picture when the board is
// set up from it by hand.
export type Beside =
    { kind: "read"; flat: ImageData } | { kind: "whole"; image: HTMLCanvasElement };

export function PositionEditor({
    draft,
    onChange,
    beside,
    heading,
    onCorners,
    onUse,
    onCancel,
}: {
    draft: Draft;
    onChange: (draft: Draft) => void;
    beside: Beside | null;
    heading: React.Ref<HTMLHeadingElement>;
    onCorners?: () => void;
    onUse: (fen: string, orientation: Color) => void;
    onCancel: () => void;
}) {
    const problem = problemOf(draft);
    const problemId = useId();
    const summaryId = useId();
    const castling = castlingOf(draft);
    const read = beside?.kind === "read";
    const left = toCheck(draft);

    return (
        <div className={LAYOUT}>
            <div className="flex min-w-0 items-center gap-4 lg:col-start-2 lg:row-start-1 lg:flex-col-reverse lg:items-start">
                {beside && (
                    <BesidePicture
                        image={beside.kind === "read" ? beside.flat : beside.image}
                        label={read ? "The diagram in your picture" : "Your picture"}
                    />
                )}
                <div className="min-w-0">
                    <h2
                        ref={heading}
                        tabIndex={-1}
                        aria-describedby={read ? summaryId : undefined}
                        className="scroll-mt-20 font-display text-2xl leading-tight outline-none sm:text-3xl"
                    >
                        {read ? "Check the position" : "Set up a position"}
                    </h2>
                    {read && (
                        <div id={summaryId} className="mt-1 text-sm sm:mt-2 sm:text-base">
                            <p className="text-muted-foreground">
                                Check this against your diagram.
                            </p>
                            <p role="status" className="font-medium tabular-nums">
                                {left === 1 && "1 square to check"}
                                {left > 1 && `${left} squares to check`}
                            </p>
                        </div>
                    )}
                </div>
            </div>

            <div className="min-w-0 lg:row-span-2 lg:row-start-1">
                {/* The picked square is a place on the screen, so a flip starts it afresh. */}
                <Squares
                    key={beside ? "picture" : draft.orientation}
                    draft={draft}
                    onChange={onChange}
                />
                <div className="mt-3 flex flex-wrap justify-center gap-1 sm:mt-4">
                    {!read && (
                        <Button
                            type="button"
                            variant="ghost"
                            className="h-11 px-3 sm:h-9"
                            onClick={() => onChange(usualStart(draft))}
                        >
                            Starting position
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="ghost"
                        className="h-11 px-3 sm:h-9"
                        onClick={() => onChange(cleared(draft))}
                    >
                        Clear the board
                    </Button>
                    {onCorners && (
                        <Button
                            type="button"
                            variant="ghost"
                            className="h-11 px-3 sm:h-9"
                            onClick={onCorners}
                        >
                            Adjust the corners
                        </Button>
                    )}
                </div>
            </div>

            <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-start-2">
                <Turn turn={draft.turn} onChange={(turn) => onChange({ ...draft, turn })} />

                {castling.length > 0 && (
                    <fieldset className="min-w-0">
                        <legend className="sr-only">Castling</legend>
                        <div className="grid max-w-md grid-cols-2 gap-x-4">
                            {castling.map(({ right, on }) => (
                                <label
                                    key={right}
                                    className="flex min-h-11 cursor-pointer select-none items-center gap-2.5 text-sm sm:min-h-9"
                                >
                                    <input
                                        type="checkbox"
                                        checked={on}
                                        onChange={() => onChange(toggleCastling(draft, right))}
                                        className="size-5 shrink-0 accent-primary sm:size-4"
                                    />
                                    {CASTLING[right]}
                                </label>
                            ))}
                        </div>
                    </fieldset>
                )}

                <label className="flex min-h-11 w-fit cursor-pointer select-none items-center gap-3 text-sm sm:min-h-9">
                    <input
                        type="checkbox"
                        role="switch"
                        checked={draft.orientation === "black"}
                        onChange={() => onChange(beside ? turnedAround(draft) : flipped(draft))}
                        className="peer sr-only"
                    />
                    <span
                        aria-hidden
                        className="flex h-6 w-10 shrink-0 items-center rounded-full border border-input bg-secondary p-0.5 transition-colors after:size-4.5 after:rounded-full after:bg-foreground after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-4 peer-checked:after:bg-primary-foreground peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 motion-reduce:after:transition-none"
                    />
                    Black at the bottom
                </label>

                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <SoftButton
                        off={problem !== null}
                        aria-describedby={problemId}
                        className="h-11 sm:h-9"
                        onClick={() => onUse(fenOfDraft(draft), draft.orientation)}
                    >
                        Use this position
                    </SoftButton>
                    <Button
                        type="button"
                        variant="ghost"
                        className="h-11 sm:h-9"
                        onClick={onCancel}
                    >
                        Cancel
                    </Button>
                    <p id={problemId} role="status" className="text-sm text-muted-foreground">
                        {problem && PROBLEM_TEXT[problem]}
                    </p>
                </div>
            </div>
        </div>
    );
}

// The picture, small on a phone so that the board and the pieces fit; tapping it shows it large.
function BesidePicture({ image, label }: { image: HTMLCanvasElement | ImageData; label: string }) {
    const [open, setOpen] = useState(false);
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger
                aria-label="Enlarge the picture"
                className="press shrink-0 cursor-zoom-in rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
            >
                <PictureCanvas
                    image={image}
                    label={label}
                    className="size-20 rounded-sm border bg-muted object-contain sm:size-44 lg:size-72"
                />
            </DialogTrigger>
            <DialogContent
                aria-describedby={undefined}
                showCloseButton={false}
                className="animate-none! gap-3 p-3 sm:max-w-xl"
            >
                <DialogTitle className="sr-only">{label}</DialogTitle>
                {/* Tapping it again is a shortcut; the button below is the control. */}
                <div onClick={() => setOpen(false)} className="cursor-zoom-out">
                    <PictureCanvas
                        image={image}
                        label={label}
                        className="max-h-[calc(100dvh-8rem)] w-full rounded-sm object-contain"
                    />
                </div>
                <DialogClose asChild>
                    <Button type="button" variant="secondary" className="h-11 sm:h-9">
                        Close
                    </Button>
                </DialogClose>
            </DialogContent>
        </Dialog>
    );
}

function Turn({ turn, onChange }: { turn: Color; onChange: (turn: Color) => void }) {
    const name = useId();
    return (
        <fieldset className="w-full max-w-sm min-w-0">
            <legend className="sr-only">Side to move</legend>
            <div className="flex w-full gap-0.5 rounded-lg border border-border bg-muted p-0.5">
                {(["white", "black"] as const).map((side) => (
                    <label
                        key={side}
                        className={cn(
                            "flex min-h-11 flex-1 cursor-pointer select-none items-center justify-center rounded-md px-3 text-sm transition-colors sm:min-h-8",
                            "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                            side === turn
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                        )}
                    >
                        <input
                            type="radio"
                            name={name}
                            checked={side === turn}
                            onChange={() => onChange(side)}
                            className="sr-only"
                        />
                        {side === "white" ? "White to move" : "Black to move"}
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
};
// Two colours, so the keyboard's place shows on every board.
const FOCUS =
    "outline-none focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-background focus-visible:ring-4 focus-visible:ring-foreground";

// The board and the pieces. Either a piece is picked and goes on every square tapped, or a square
// is, and the next piece goes there.
function Squares({ draft, onChange }: { draft: Draft; onChange: (draft: Draft) => void }) {
    const [picked, setPicked] = useState<string | null>(null);
    const [chosen, setChosen] = useState<number | null>(null); // as seen: 0 is the top left
    const [cursor, setCursor] = useState(0); // the one square Tab reaches; the arrows move it
    const board = useRef<HTMLDivElement>(null);
    // From a place on the screen to its square, and back.
    const at = (seen: number) => (draft.orientation === "white" ? seen : 63 - seen);

    function tapSquare(seen: number) {
        setCursor(seen);
        if (picked !== null) onChange(setSquare(draft, at(seen), picked));
        else {
            onChange(checked(draft, at(seen)));
            setChosen(chosen === seen ? null : seen);
        }
    }

    function tapPiece(piece: string) {
        if (chosen !== null) {
            onChange(setSquare(draft, at(chosen), piece));
            setChosen(null);
        } else setPicked(picked === piece ? null : piece);
    }

    function onKeyDown(e: React.KeyboardEvent, seen: number) {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === "Delete" || e.key === "Backspace") {
            e.preventDefault();
            onChange(setSquare(draft, at(seen), EMPTY));
            return;
        }
        const way = ARROWS[e.key];
        if (!way) return;
        e.preventDefault();
        const x = (seen % 8) + way[0];
        const y = (seen >> 3) + way[1];
        if (x < 0 || x > 7 || y < 0 || y > 7) return;
        setCursor(y * 8 + x);
        (board.current?.children[y * 8 + x] as HTMLElement | undefined)?.focus();
    }

    return (
        <>
            <div className={BOARD_WIDTH}>
                <BoardFrame>
                    <div
                        ref={board}
                        role="group"
                        aria-label="Board"
                        className="grid size-full touch-manipulation grid-cols-8 grid-rows-8 overflow-hidden rounded-[4px]"
                    >
                        {Array.from({ length: 64 }, (_, seen) => {
                            const i = at(seen);
                            const name = squareName(i);
                            const piece = draft.squares[i]!;
                            const unsure = draft.unsure[i]!;
                            const light = ((i % 8) + (i >> 3)) % 2 === 0;
                            return (
                                <button
                                    key={seen}
                                    type="button"
                                    tabIndex={seen === cursor ? 0 : -1}
                                    aria-label={`${name}, ${pieceName(piece)}${unsure ? ", check this square" : ""}`}
                                    aria-pressed={chosen === seen || undefined}
                                    onClick={() => tapSquare(seen)}
                                    onKeyDown={(e) => onKeyDown(e, seen)}
                                    className={cn("relative min-h-0 min-w-0", FOCUS)}
                                    style={{
                                        backgroundColor: light
                                            ? "var(--square-light)"
                                            : "var(--square-dark)",
                                    }}
                                >
                                    {(chosen === seen || unsure) && (
                                        <span
                                            className="absolute inset-0"
                                            style={
                                                chosen === seen
                                                    ? {
                                                          backgroundColor:
                                                              "color-mix(in oklch, var(--board-highlight) 55%, transparent)",
                                                      }
                                                    : {
                                                          boxShadow:
                                                              "inset 0 0 0 3px var(--board-highlight)",
                                                      }
                                            }
                                        />
                                    )}
                                    <Coordinates seen={seen} name={name} light={light} />
                                    {piece !== EMPTY && <PieceImage piece={piece} fill />}
                                    {unsure && (
                                        <span className="absolute right-0 top-0 grid size-[42%] max-h-5 max-w-5 place-items-center rounded-full border border-foreground bg-background text-[clamp(0.625rem,2.6vw,0.8125rem)] font-bold leading-none text-foreground">
                                            ?
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </BoardFrame>
            </div>

            <div
                role="group"
                aria-label="Pieces"
                className="mx-auto mt-6 grid w-full max-w-[34rem] touch-manipulation grid-cols-7 gap-1 sm:mt-7"
            >
                {[...PIECES.white, ...PIECES.black].map((piece) => (
                    <PaletteButton
                        key={piece}
                        label={pieceName(piece)}
                        picked={picked === piece}
                        onClick={() => tapPiece(piece)}
                    >
                        <span className="size-9">
                            <PieceImage piece={piece} />
                        </span>
                    </PaletteButton>
                ))}
                <PaletteButton
                    label="Empty square"
                    picked={picked === EMPTY}
                    onClick={() => tapPiece(EMPTY)}
                    className="col-start-7 row-span-2 row-start-1 flex-col gap-1.5"
                >
                    <span
                        aria-hidden
                        className="size-6 rounded-[2px] border-2 border-dashed border-current"
                    />
                    <span className="text-[11px] font-medium leading-tight">Empty square</span>
                </PaletteButton>
            </div>
        </>
    );
}

// The rank down the left edge and the file along the bottom, in the opposite square colour.
function Coordinates({ seen, name, light }: { seen: number; name: string; light: boolean }) {
    const color = light ? "var(--square-dark)" : "var(--square-light)";
    const style = "absolute text-[clamp(0.5rem,2vw,0.75rem)] leading-none";
    return (
        <>
            {seen % 8 === 0 && (
                <span aria-hidden className={cn(style, "left-0.5 top-0.5")} style={{ color }}>
                    {name[1]}
                </span>
            )}
            {seen >= 56 && (
                <span aria-hidden className={cn(style, "bottom-0.5 right-0.5")} style={{ color }}>
                    {name[0]}
                </span>
            )}
        </>
    );
}

function PaletteButton({
    label,
    picked,
    onClick,
    className,
    children,
}: {
    label: string;
    picked: boolean;
    onClick: () => void;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            aria-pressed={picked}
            title={label}
            onClick={onClick}
            className={cn(
                "press flex min-h-11 items-center justify-center rounded-md bg-square-light text-neutral-900 outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-foreground",
                picked
                    ? "z-10 ring-[3px] ring-primary"
                    : "ring-1 ring-border hover:ring-foreground",
                className,
            )}
        >
            {children}
        </button>
    );
}

// The chosen piece set, as on every board (app/pieces.css).
function PieceImage({ piece, fill = false }: { piece: string; fill?: boolean }) {
    const color = piece === piece.toUpperCase() ? "w" : "b";
    return (
        <span
            aria-hidden
            className={cn(
                "block bg-contain bg-center bg-no-repeat",
                fill ? "absolute inset-0" : "size-full",
            )}
            style={{ backgroundImage: `var(--piece-${color}${piece.toUpperCase()})` }}
        />
    );
}
