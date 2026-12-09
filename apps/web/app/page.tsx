import Link from "next/link";
import { ArrowRight, Coins, Handshake, Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const STEPS = [
    {
        icon: Handshake,
        title: "Same entry, both sides",
        body: "You and your opponent each pay the same entry fee. Nobody else puts money on the game.",
    },
    {
        icon: Coins,
        title: "Prize set before move one",
        body: "The prize is announced before the first move and never changes. You know exactly what you're playing for.",
    },
    {
        icon: Trophy,
        title: "Win the game, take the prize",
        body: "Checkmate, flag or resignation: the server decides, and the winner is paid the announced prize.",
    },
];

export default function Home() {
    return (
        <main>
            <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-14 md:grid-cols-[1.15fr_1fr] md:pt-24">
                <div className="animate-rise-in">
                    <Badge variant="outline" className="mb-6 border-brass/40 text-brass">
                        Practice tables open · No money yet
                    </Badge>
                    <h1 className="font-display text-5xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
                        Two players.
                        <br />
                        <span className="text-brass">One announced prize.</span>
                    </h1>
                    <p className="mt-6 max-w-md text-lg text-muted-foreground">
                        Head-to-head chess for stakes. Both sides pay the same entry, the prize is
                        set before the first move, and the winner takes it.
                    </p>
                    <div className="mt-8 flex flex-wrap gap-3">
                        <Button asChild size="lg">
                            <Link href="/lobby">
                                Take a seat <ArrowRight aria-hidden />
                            </Link>
                        </Button>
                        <Button asChild size="lg" variant="ghost">
                            <a href="#how-it-works">How it works</a>
                        </Button>
                    </div>
                </div>

                <TicketCard />
            </section>

            <section id="how-it-works" className="border-t border-border/60 bg-felt-deep/60">
                <div className="mx-auto max-w-6xl px-4 py-20">
                    <h2 className="font-display text-4xl font-semibold">How a table works</h2>
                    <ol className="mt-10 grid gap-5 md:grid-cols-3">
                        {STEPS.map(({ icon: Icon, title, body }, i) => (
                            <li
                                key={title}
                                className="rounded-xl border border-border bg-card p-6 shadow-card"
                            >
                                <div className="flex items-center gap-3">
                                    <span className="grid size-10 place-items-center rounded-lg bg-brass/15 text-brass ring-1 ring-brass/30">
                                        <Icon className="size-5" aria-hidden />
                                    </span>
                                    <span className="font-display text-lg text-muted-foreground">
                                        Step {i + 1}
                                    </span>
                                </div>
                                <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                                    {body}
                                </p>
                            </li>
                        ))}
                    </ol>
                </div>
            </section>

            <footer className="mx-auto max-w-6xl px-4 py-10 text-sm text-muted-foreground">
                Chesshouse is in practice mode: games are real, money is not. Real-stakes tables
                open after accounts, verification and payments are in place.
            </footer>
        </main>
    );
}

// The example from the concept: $20 + $20 in, $35 prize, $5 to the house.
function TicketCard() {
    return (
        <div className="animate-rise-in rounded-2xl border border-brass/30 bg-card p-6 shadow-card [animation-delay:120ms] sm:p-8">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>Table 12 · 5+3 Blitz</span>
                <Badge variant="secondary">Example</Badge>
            </div>
            <div className="mt-6 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
                <Player name="Mara" fee="$20" />
                <span className="font-display text-2xl text-muted-foreground">vs</span>
                <Player name="Theo" fee="$20" />
            </div>
            <div className="my-6 border-t border-dashed border-border" />
            <div className="text-center">
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                    Announced prize
                </p>
                <p className="font-display text-6xl font-semibold text-brass">$35</p>
                <p className="mt-2 text-sm text-muted-foreground">
                    Pot <span className="tabular-nums text-foreground">$40</span> · House{" "}
                    <span className="tabular-nums text-foreground">$5</span>
                </p>
            </div>
        </div>
    );
}

function Player({ name, fee }: { name: string; fee: string }) {
    return (
        <div className="rounded-xl bg-felt/50 p-4 ring-1 ring-border">
            <p className="font-semibold">{name}</p>
            <p className="text-sm text-muted-foreground">
                Entry <span className="tabular-nums text-foreground">{fee}</span>
            </p>
        </div>
    );
}
