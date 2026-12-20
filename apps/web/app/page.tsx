import type { Metadata } from "next";
import Link from "next/link";
import { getOpening, openings } from "@chesshouse/openings";
import { MiniBoard } from "@/components/board/mini-board";
import { TeachingBoard } from "@/components/landing/teaching-board";
import { WelcomeBack } from "@/components/landing/welcome-back";
import { Button } from "@/components/ui/button";
import { allSummaries, shelves } from "@/lib/summaries";

// The site's own address, for share previews. The title, description and card come from the
// root layout and app/opengraph-image.tsx (this segment's own image, so it isn't lost).
export const metadata: Metadata = {
    alternates: { canonical: "/" },
    openGraph: { siteName: "Chesshouse", type: "website", locale: "en_GB", url: "/" },
};

export default function Home() {
    const italian = getOpening("italian-game")!;
    const line = italian.lines[0]!;
    // The visitor is handed White's 4th move (c3) once the bishop is on c4 and Black has replied.
    const yourTurnAt = line.steps.find((s) => s.ply >= 7 && s.color === "white")?.ply ?? 7;
    const illustration = line.steps[4]!; // after 3.Bc4
    const contents = shelves(allSummaries());
    const names = Object.fromEntries(openings.map((o) => [o.slug, o.name]));

    return (
        <main>
            <WelcomeBack names={names} />

            <section className="mx-auto grid max-w-6xl gap-x-16 gap-y-12 px-4 pb-24 pt-14 md:grid-cols-[1fr_minmax(0,30rem)] md:pt-20">
                <div className="md:pt-6">
                    <h1 className="font-display text-5xl leading-[1.04] tracking-tight sm:text-6xl lg:text-7xl">
                        Every opening move has a reason.
                    </h1>
                    <p className="mt-6 max-w-[34ch] font-serif text-2xl leading-snug text-foreground/85">
                        Learn the reason, then play the move from memory until it&apos;s yours.
                    </p>
                    <p className="mt-6 max-w-[52ch] leading-relaxed text-muted-foreground">
                        Chesshouse teaches the openings strong players use, one move and one
                        sentence at a time. The board here is a real lesson: watch it, then play the
                        move it hands you.
                    </p>
                    <div className="mt-9 flex flex-wrap gap-3">
                        <Button asChild size="lg">
                            <Link href={`/openings/italian-game/${line.id}/learn`}>
                                Start the Italian Game
                            </Link>
                        </Button>
                        <Button asChild size="lg" variant="ghost">
                            <Link href="/openings">Browse openings</Link>
                        </Button>
                    </div>
                </div>
                <TeachingBoard slug="italian-game" line={line} yourTurnAt={yourTurnAt} />
            </section>

            <section className="border-y border-border bg-card" aria-labelledby="how">
                <div className="mx-auto max-w-6xl px-4 py-20">
                    <h2 id="how" className="font-display text-4xl">
                        Three steps, repeated
                    </h2>
                    <ol className="mt-12 grid gap-12 md:grid-cols-3 md:gap-10">
                        <Step
                            n={1}
                            title="Learn"
                            body="Step through a line. Each move comes with a sentence or two on why it is played: the square it fights for, the plan it starts."
                        >
                            <MiniBoard
                                fen={illustration.fenAfter}
                                arrow={{ from: "c4", to: "f7" }}
                                label="Learn: the bishop on c4 aims at f7"
                                className="w-28"
                            />
                        </Step>
                        <Step
                            n={2}
                            title="Drill"
                            body="Play your side from memory while the board answers. Miss a move and you get one more try, then the answer."
                        >
                            <MiniBoard
                                fen={line.steps[5]!.fenAfter}
                                dots={["c3"]}
                                label="Drill: your move, c3"
                                className="w-28"
                            />
                        </Step>
                        <Step
                            n={3}
                            title="Review"
                            body="Lines come back just before you would forget them: often at first, then weeks apart once you know them."
                        >
                            <ReviewMarks />
                        </Step>
                    </ol>
                </div>
            </section>

            <section className="mx-auto max-w-6xl px-4 py-20" aria-labelledby="contents">
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                    <h2 id="contents" className="font-display text-4xl">
                        What&apos;s inside
                    </h2>
                    <Link
                        href="/openings"
                        className="-my-3 inline-block py-3 text-primary underline-offset-4 hover:underline"
                    >
                        See every opening
                    </Link>
                </div>
                <div className="mt-10 grid gap-10 md:grid-cols-3">
                    {contents.map((shelf) => (
                        <div key={shelf.id}>
                            <h3 className="border-b border-border pb-2 text-sm text-muted-foreground">
                                {shelf.title}
                            </h3>
                            <ul className="mt-3 grid gap-1">
                                {shelf.items.map((o) => (
                                    <li key={o.slug}>
                                        <Link
                                            href={`/openings/${o.slug}`}
                                            className="flex items-baseline justify-between gap-3 rounded py-1.5 font-serif text-xl hover:text-primary"
                                        >
                                            <span>{o.name}</span>
                                            <span className="text-sm text-muted-foreground tabular-nums">
                                                {(() => {
                                                    const n = o.lines.filter(
                                                        (l) => l.kind !== "sideline",
                                                    ).length;
                                                    return `${n} ${n === 1 ? "line" : "lines"}`;
                                                })()}
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
            </section>
        </main>
    );
}

function Step({
    n,
    title,
    body,
    children,
}: {
    n: number;
    title: string;
    body: string;
    children: React.ReactNode;
}) {
    return (
        <li className="grid grid-cols-[7rem_1fr] items-start gap-5 md:grid-cols-1">
            <div>{children}</div>
            <div>
                <h3 className="font-display text-2xl">
                    <span className="mr-2 text-muted-foreground tabular-nums">{n}.</span>
                    {title}
                </h3>
                <p className="mt-2 max-w-[40ch] leading-relaxed text-muted-foreground">{body}</p>
            </div>
        </li>
    );
}

// Spaced review, drawn: review dates spreading further apart.
function ReviewMarks() {
    const days = [0, 1, 3, 8, 21, 55];
    return (
        <svg
            viewBox="0 0 112 112"
            className="w-28"
            role="img"
            aria-label="Review dates spreading out over time"
        >
            <line
                x1="6"
                y1="70"
                x2="106"
                y2="70"
                style={{ stroke: "var(--border)" }}
                strokeWidth="2"
            />
            {days.map((d) => {
                const x = 6 + (Math.log1p(d) / Math.log1p(55)) * 100;
                return (
                    <g key={d}>
                        <circle cx={x} cy={70} r={5} style={{ fill: "var(--primary)" }} />
                        <text
                            x={x}
                            y={92}
                            textAnchor="middle"
                            style={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                        >
                            {d === 0 ? "" : d < 14 ? `${d}d` : `${Math.round(d / 7)}w`}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}
