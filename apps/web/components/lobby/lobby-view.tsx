"use client";

import { useState } from "react";
import { Hourglass, Loader2, Swords, X } from "lucide-react";
import { TIME_CONTROLS, type LobbyGame, type TimeControl } from "@chesshouse/shared/protocol";
import { rakeFor } from "@chesshouse/shared/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { useConnection } from "@/lib/game/use-connection";
import { useLobby } from "@/lib/game/use-lobby";
import { money, timeControlLabel } from "@/lib/format";

const FEES_CENTS = [100, 500, 1000, 2000, 5000, 10000];
// Practice default only: 12.5% of the pot, the concept's $20 + $20 -> $35 example.
// The real rake schedule is an open question (CLAUDE.md).
const defaultPrize = (feeCents: number) => 2 * feeCents - Math.round((2 * feeCents) / 8);

export function LobbyView() {
    const { games, waitingOn, create, cancel, join } = useLobby();
    const { me, status } = useConnection();

    return (
        <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[380px_1fr]">
            <div className="flex flex-col gap-6">
                {waitingOn ? (
                    <WaitingCard
                        game={games?.find((g) => g.gameId === waitingOn)}
                        onCancel={() => cancel(waitingOn)}
                    />
                ) : (
                    <CreateGameCard onCreate={create} disabled={status !== "open"} />
                )}
            </div>

            <section aria-labelledby="open-tables">
                <div className="mb-4 flex items-end justify-between">
                    <div>
                        <h1 id="open-tables" className="font-display text-4xl font-semibold">
                            Open tables
                        </h1>
                        <p className="text-sm text-muted-foreground">
                            Join one to start at once. Colors are drawn at random.
                        </p>
                    </div>
                    <Badge variant="outline" className="border-brass/40 text-brass">
                        Practice
                    </Badge>
                </div>

                {games === null ? (
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-card/60 p-8 text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                        Connecting to the tables...
                    </div>
                ) : games.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border bg-card/40 p-10 text-center">
                        <p className="font-display text-2xl">No open tables</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Open one and wait for a challenger, or open this page in a second window
                            to play yourself.
                        </p>
                    </div>
                ) : (
                    <ul className="flex flex-col gap-3">
                        {games.map((game) => (
                            <GameRow
                                key={game.gameId}
                                game={game}
                                mine={game.creator.userId === me?.userId}
                                onJoin={() => join(game.gameId)}
                            />
                        ))}
                    </ul>
                )}
            </section>
        </main>
    );
}

function CreateGameCard({
    onCreate,
    disabled,
}: {
    onCreate: (tc: TimeControl, feeCents: number, prizeCents: number) => void;
    disabled: boolean;
}) {
    const [timeControl, setTimeControl] = useState<TimeControl>("5+3");
    const [feeCents, setFeeCents] = useState(2000);
    const [prizeInput, setPrizeInput] = useState(String(defaultPrize(2000) / 100));

    const prizeCents = Math.round(Number(prizeInput) * 100);
    const pot = 2 * feeCents;
    const prizeValid = Number.isFinite(prizeCents) && prizeCents > 0 && prizeCents <= pot;

    return (
        <Card className="shadow-card">
            <CardHeader>
                <CardTitle className="font-display text-3xl">Open a table</CardTitle>
                <CardDescription>
                    Set the terms. Your opponent sees them before joining.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <form
                    className="flex flex-col gap-5"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (prizeValid) onCreate(timeControl, feeCents, prizeCents);
                    }}
                >
                    <Field label="Time control" id="tc">
                        <Select
                            value={timeControl}
                            onValueChange={(v) => setTimeControl(v as TimeControl)}
                        >
                            <SelectTrigger id="tc" className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {TIME_CONTROLS.map((tc) => (
                                    <SelectItem key={tc} value={tc}>
                                        {timeControlLabel(tc)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>

                    <Field label="Entry fee (each player)" id="fee">
                        <Select
                            value={String(feeCents)}
                            onValueChange={(v) => {
                                setFeeCents(Number(v));
                                setPrizeInput(String(defaultPrize(Number(v)) / 100));
                            }}
                        >
                            <SelectTrigger id="fee" className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {FEES_CENTS.map((c) => (
                                    <SelectItem key={c} value={String(c)}>
                                        {money(c)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>

                    <Field label="Announced prize" id="prize">
                        <div className="relative">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                                $
                            </span>
                            <Input
                                id="prize"
                                inputMode="decimal"
                                value={prizeInput}
                                onChange={(e) => setPrizeInput(e.target.value)}
                                className="pl-7 tabular-nums"
                                aria-invalid={!prizeValid}
                            />
                        </div>
                    </Field>

                    <dl className="grid grid-cols-3 gap-2 rounded-lg bg-felt/40 p-3 text-center text-sm ring-1 ring-border">
                        <Stat label="Pot" value={money(pot)} />
                        <Stat label="Prize" value={prizeValid ? money(prizeCents) : "-"} brass />
                        <Stat
                            label="House"
                            value={prizeValid ? money(rakeFor(feeCents, prizeCents)) : "-"}
                        />
                    </dl>
                    {!prizeValid && (
                        <p className="-mt-2 text-sm text-destructive">
                            The prize must be more than $0 and at most the pot ({money(pot)}).
                        </p>
                    )}

                    <Button type="submit" size="lg" disabled={disabled || !prizeValid}>
                        <Swords aria-hidden /> Open table
                    </Button>
                    <p className="-mt-2 text-center text-xs text-muted-foreground">
                        Practice mode: amounts are for show, nothing is charged.
                    </p>
                </form>
            </CardContent>
        </Card>
    );
}

function WaitingCard({ game, onCancel }: { game: LobbyGame | undefined; onCancel: () => void }) {
    return (
        <Card className="border-brass/40 shadow-card">
            <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display text-3xl">
                    <Hourglass
                        className="size-6 animate-pulse text-brass motion-reduce:animate-none"
                        aria-hidden
                    />
                    Waiting for a challenger
                </CardTitle>
                <CardDescription>
                    Your table is listed. The game starts the moment someone joins.
                </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                {game && (
                    <dl className="grid grid-cols-3 gap-2 rounded-lg bg-felt/40 p-3 text-center text-sm ring-1 ring-border">
                        <Stat label="Clock" value={game.timeControl} />
                        <Stat label="Entry" value={money(game.feeCents)} />
                        <Stat label="Prize" value={money(game.prizeCents)} brass />
                    </dl>
                )}
                <Button variant="outline" onClick={onCancel}>
                    <X aria-hidden /> Close table
                </Button>
            </CardContent>
        </Card>
    );
}

function GameRow({ game, mine, onJoin }: { game: LobbyGame; mine: boolean; onJoin: () => void }) {
    return (
        <li className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-4 shadow-card animate-rise-in">
            <div className="min-w-32 flex-1">
                <p className="font-semibold">
                    {game.creator.name}
                    {mine && <span className="ml-2 text-xs font-normal text-brass">(you)</span>}
                </p>
                <p className="text-sm text-muted-foreground">
                    {timeControlLabel(game.timeControl)}
                </p>
            </div>
            <div className="text-right text-sm">
                <p className="text-muted-foreground">
                    Entry{" "}
                    <span className="tabular-nums text-foreground">{money(game.feeCents)}</span>
                </p>
                <p className="font-display text-2xl font-semibold leading-none text-brass">
                    {money(game.prizeCents)}
                </p>
            </div>
            <Button onClick={onJoin} disabled={mine} className="w-full sm:w-auto">
                {mine ? "Your table" : "Join"}
            </Button>
        </li>
    );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
    return (
        <div className="flex flex-col gap-2">
            <label htmlFor={id} className="text-sm font-medium">
                {label}
            </label>
            {children}
        </div>
    );
}

function Stat({ label, value, brass }: { label: string; value: string; brass?: boolean }) {
    return (
        <div>
            <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
            <dd className={brass ? "font-semibold tabular-nums text-brass" : "tabular-nums"}>
                {value}
            </dd>
        </div>
    );
}
