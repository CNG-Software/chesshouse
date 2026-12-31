"use client";

// Header "Board and theme" dialog: appearance (light, dark, system), board colours and piece
// set, with a live preview, and the install option when the browser offers one. Every choice
// applies at once and is remembered (lib/theme.ts).
// The tiles preview their own board or set through data-board / data-pieces, so no colours
// are repeated here.
import { Palette } from "lucide-react";
import { MiniBoard } from "@/components/board/mini-board";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { useInstall } from "@/lib/pwa";
import {
    BOARDS,
    MODES,
    PIECE_SETS,
    setBoard,
    setMode,
    setPieces,
    useBoard,
    useMode,
    usePieces,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

// Italian Game after 1.e4 e5 2.Nf3 Nc6 3.Bc4, with the bishop's eye on f7.
const PREVIEW_FEN = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3";

export function ThemePicker() {
    return (
        <Dialog>
            <DialogTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    className="max-sm:size-11"
                    aria-label="Board and theme"
                    title="Board and theme"
                >
                    <Palette aria-hidden />
                </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[calc(100dvh-2rem)] gap-6 overflow-y-auto p-4 sm:max-w-lg sm:p-6">
                <DialogHeader>
                    <DialogTitle className="font-display text-2xl">Board and theme</DialogTitle>
                    <DialogDescription>Changes apply straight away.</DialogDescription>
                </DialogHeader>
                <Settings />
            </DialogContent>
        </Dialog>
    );
}

// Only rendered while the dialog is open, so always after hydration.
function Settings() {
    const mode = useMode();
    const board = useBoard();
    const pieces = usePieces();
    const credit = PIECE_SETS.find((p) => p.id === pieces) ?? PIECE_SETS[0]!;

    return (
        <>
            <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
                <div className="m-3 w-36 shrink-0 rounded-[4px] shadow-board">
                    <MiniBoard
                        fen={PREVIEW_FEN}
                        arrow={{ from: "c4", to: "f7" }}
                        className="w-full"
                        label="Preview of the chosen board and pieces: the Italian Game"
                    />
                </div>

                <fieldset className="w-full min-w-0">
                    <legend className="mb-2 text-sm font-medium">Appearance</legend>
                    <div className="flex w-full gap-0.5 rounded-lg border border-border bg-muted p-0.5">
                        {MODES.map((m) => {
                            const checked = m.id === mode;
                            return (
                                <label
                                    key={m.id}
                                    className={cn(
                                        "flex flex-1 cursor-pointer select-none items-center justify-center rounded-md px-3 py-1.5 text-sm transition-colors",
                                        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                                        checked
                                            ? "bg-primary text-primary-foreground"
                                            : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                                    )}
                                >
                                    <input
                                        type="radio"
                                        name="appearance"
                                        value={m.id}
                                        checked={checked}
                                        onChange={() => setMode(m.id)}
                                        className="sr-only"
                                    />
                                    {m.name}
                                </label>
                            );
                        })}
                    </div>
                    {mode === "system" && (
                        <p className="mt-2 text-sm text-muted-foreground">
                            Follows your device&rsquo;s light or dark setting.
                        </p>
                    )}
                </fieldset>
            </div>

            <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-medium">Board</legend>
                <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                    {BOARDS.map((b) => (
                        <Tile
                            key={b.id}
                            name="board"
                            value={b.id}
                            label={b.name}
                            checked={b.id === board}
                            onSelect={() => setBoard(b.id)}
                        >
                            <span
                                data-board={b.id}
                                className="block rounded-[3px] p-1"
                                style={{ backgroundColor: "var(--frame)" }}
                            >
                                <span className="grid aspect-square grid-cols-4 overflow-hidden rounded-[2px]">
                                    {Array.from({ length: 16 }, (_, i) => (
                                        <span
                                            key={i}
                                            style={{
                                                backgroundColor:
                                                    (i + Math.floor(i / 4)) % 2 === 0
                                                        ? "var(--square-light)"
                                                        : "var(--square-dark)",
                                            }}
                                        />
                                    ))}
                                </span>
                            </span>
                        </Tile>
                    ))}
                </div>
            </fieldset>

            <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-medium">Pieces</legend>
                <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                    {PIECE_SETS.map((p) => (
                        <Tile
                            key={p.id}
                            name="pieces"
                            value={p.id}
                            label={p.name}
                            checked={p.id === pieces}
                            onSelect={() => setPieces(p.id)}
                        >
                            <span
                                data-pieces={p.id}
                                className="flex aspect-[2/1] items-center justify-center rounded-[3px] px-0.5"
                                style={{ backgroundColor: "var(--square-light)" }}
                            >
                                <Piece piece="wK" />
                                <Piece piece="bN" />
                            </span>
                        </Tile>
                    ))}
                </div>
                <p className="mt-3 text-sm text-muted-foreground">
                    <a
                        href={credit.source}
                        target="_blank"
                        rel="noopener"
                        className="underline underline-offset-2 hover:text-foreground"
                    >
                        {credit.name}
                    </a>{" "}
                    by {credit.author},{" "}
                    <a
                        href={credit.licenceUrl}
                        target="_blank"
                        rel="noopener"
                        className="underline underline-offset-2 hover:text-foreground"
                    >
                        {credit.licence}
                    </a>
                </p>
            </fieldset>

            <InstallApp />
            <p className="mt-4 text-sm text-muted-foreground">
                Diagrams are read with{" "}
                <a
                    href="https://github.com/scoriiu/fenshot"
                    target="_blank"
                    rel="noopener"
                    className="underline underline-offset-2 hover:text-foreground"
                >
                    fenshot
                </a>{" "}
                by Danubian Research AG,{" "}
                <a
                    href="/data/licences/fenshot.txt"
                    target="_blank"
                    rel="noopener"
                    className="underline underline-offset-2 hover:text-foreground"
                >
                    MIT
                </a>
            </p>
            <p className="mt-1 text-sm tabular-nums text-faint-foreground">
                Version {process.env.NEXT_PUBLIC_APP_VERSION}
            </p>
        </>
    );
}

// Install as an app: Chrome's own prompt where the browser offers one, a one-line tip on iPhone
// and iPad (Safari has no prompt). Hidden once installed and where neither applies.
function InstallApp() {
    const { canInstall, iosTip, installed, install } = useInstall();
    if (installed || !(canInstall || iosTip)) return null;

    return (
        <section aria-labelledby="install-app" className="min-w-0">
            <h3 id="install-app" className="mb-2 text-sm font-medium">
                App
            </h3>
            {canInstall ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Button variant="secondary" onClick={() => void install()}>
                        Install app
                    </Button>
                    <p className="text-sm text-muted-foreground">
                        Opens like an app and works offline.
                    </p>
                </div>
            ) : (
                <p className="text-sm text-muted-foreground">
                    On iPhone or iPad, tap Share, then Add to Home Screen.
                </p>
            )}
        </section>
    );
}

// One choice in a tile grid: a native radio (so arrow keys move and screen readers announce
// "x of 8, selected") inside a label with the preview and the name.
function Tile({
    name,
    value,
    label,
    checked,
    onSelect,
    children,
}: {
    name: string;
    value: string;
    label: string;
    checked: boolean;
    onSelect: () => void;
    children: React.ReactNode;
}) {
    return (
        <label
            className={cn(
                "flex min-w-0 cursor-pointer select-none flex-col gap-1.5 rounded-md p-1 transition-colors sm:p-1.5",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                checked
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
        >
            <input
                type="radio"
                name={name}
                value={value}
                checked={checked}
                onChange={onSelect}
                className="sr-only"
            />
            <span
                aria-hidden
                className={cn(
                    "block rounded-[4px] transition-colors",
                    checked
                        ? "ring-2 ring-primary ring-offset-2 ring-offset-secondary"
                        : "ring-1 ring-border",
                )}
            >
                {children}
            </span>
            <span className="text-center text-xs leading-tight">{label}</span>
        </label>
    );
}

function Piece({ piece }: { piece: "wK" | "bN" }) {
    return (
        <span
            className="aspect-square h-full bg-contain bg-center bg-no-repeat"
            style={{ backgroundImage: `var(--piece-${piece})` }}
        />
    );
}
