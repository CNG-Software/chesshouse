// What each puzzle teaches, in our own words: one sentence per Lichess theme we use, chosen for a
// puzzle by priority. Lichess's own descriptions are not copied. Its tagger decides what a theme
// means (github.com/ornicar/lichess-puzzler, tagger/cook.py), and every sentence here holds for
// everything it tags: a "pin" is always against the king, an "attraction" may lure any big piece.
// Themes that say nothing about the idea (short, middlegame, advantage, master, ...) aren't here,
// and neither are three mates whose tags are too loose for a true sentence: bodenMate and
// doubleBishopMate (one of the bishops may do nothing) and cornerMate (the king may not be in a
// corner). Rarer patterns (hook, Arabian, ...) are left out too, as no chosen puzzle proves their
// sentence. All of those say "Checkmate in one." and so on instead.
import type { PuzzleStep, Side } from "./types";

type Theme = {
    theme: string; // Lichess's name for it
    idea: string | Record<Side, string>; // per learner's side when the square differs
    // What the moves themselves can prove about it. Lichess's tags can be voted on by players, so
    // a tag that fails its test is skipped and the next one speaks.
    fits?: (learner: PuzzleStep[], mate: boolean, all: PuzzleStep[]) => boolean;
};

// The mating move is made by one of these pieces (a promoted pawn counts as its new piece).
const matedBy = (pieces: string) => (learner: PuzzleStep[], mate: boolean) => {
    const san = learner[learner.length - 1]!.san;
    const piece = /=([QRBN])/.exec(san)?.[1] ?? (/^[KQRBN]/.test(san) ? san[0]! : "P");
    return mate && pieces.includes(piece);
};
const mateIn = (moves: number) => (learner: PuzzleStep[], mate: boolean) =>
    mate && learner.length === moves;
const noMate = (_: PuzzleStep[], mate: boolean) => !mate;
const twoChecks = (learner: PuzzleStep[]) => learner.filter((s) => /[+#]$/.test(s.san)).length >= 2;
const some = (san: RegExp) => (learner: PuzzleStep[]) => learner.some((s) => san.test(s.san));

// Most specific first: the first theme that a puzzle has and that fits its moves is its idea.
export const PUZZLE_THEMES: readonly Theme[] = [
    // Named checkmates
    {
        theme: "smotheredMate",
        idea: "Smothered mate: the knight gives check, and the king is hemmed in by its own pieces.",
        fits: matedBy("N"),
    },
    {
        theme: "operaMate",
        idea: "Opera mate: the rook gives mate next to the king, protected by a bishop.",
        fits: matedBy("R"),
    },
    {
        theme: "pillsburysMate",
        idea: "Pillsbury's mate: the rook gives check while the bishop covers the king's way out.",
        fits: matedBy("R"),
    },
    {
        theme: "morphysMate",
        idea: "Morphy's mate: the bishop gives check while the rook covers the king's way out.",
        fits: matedBy("B"),
    },
    {
        theme: "swallowstailMate",
        idea: "Swallow's tail mate: the queen gives check, and the king's own pieces block its retreat.",
        fits: isSwallowtail,
    },
    {
        theme: "dovetailMate",
        idea: "Dovetail mate: the queen gives check diagonally next to a king its own pieces hem in.",
        fits: matedBy("Q"),
    },
    {
        theme: "epauletteMate",
        idea: "Epaulette mate: the king's own pieces stand on both sides of it and block its escape.",
        fits: isEpaulette,
    },
    {
        theme: "backRankMate",
        idea: "Back-rank mate: the king's own pieces keep it from stepping off the back rank.",
        fits: matedBy("QR"),
    },
    // Tactics
    {
        theme: "doubleCheck",
        idea: "A double check: two pieces give check at once, so blocking or taking one isn't enough.",
        fits: some(/[+#]$/),
    },
    {
        theme: "trappedPiece",
        idea: "A trapped piece: it has no safe square left, so it can be won.",
        fits: (_, mate, all) => !mate && !hasExchange(all),
    },
    {
        theme: "skewer",
        idea: "A skewer: the more valuable piece has to step aside, and the one behind it falls.",
        fits: noMate,
    },
    {
        theme: "intermezzo",
        idea: "An in-between move: something stronger comes first, and the recapture can wait.",
        fits: noMate,
    },
    {
        theme: "fork",
        idea: "A fork: one piece attacks two at once.",
        fits: noMate,
    },
    {
        theme: "underPromotion",
        idea: "An underpromotion: here a smaller piece does more than a queen.",
        fits: some(/=[RBN]/),
    },
    {
        theme: "promotion",
        idea: "A promotion: the pawn makes it to the last rank.",
        fits: some(/=Q/),
    },
    {
        theme: "castling",
        idea: "Castling with check: the king steps aside and the rook joins the attack at once.",
        fits: some(/^O-O(-O)?[+#]$/),
    },
    {
        theme: "interference",
        idea: "Interference: a piece in between cuts a defender off from what it was guarding.",
    },
    {
        theme: "capturingDefender",
        idea: "Removing the defender: first take the piece that guards the key square, then strike.",
        fits: some(/x/),
    },
    {
        theme: "deflection",
        idea: "Deflection: an enemy piece is forced away from what it was guarding.",
    },
    {
        theme: "attraction",
        idea: "Attraction: an enemy piece is lured onto a square where it can be attacked.",
    },
    {
        theme: "discoveredCheck",
        idea: "A discovered check: one piece moves, and the piece behind it gives check.",
        fits: some(/[+#]$/),
    },
    {
        theme: "discoveredAttack",
        idea: "A discovered attack: one piece moves and opens a line for the piece behind it.",
    },
    {
        theme: "xRayAttack",
        idea: "An X-ray: a piece backs up a square through the enemy piece in front of it.",
    },
    {
        theme: "clearance",
        idea: "Clearance: one piece moves out of the way so that another can use its square or line.",
    },
    {
        theme: "hangingPiece",
        idea: "A loose piece: it isn't protected well enough, so take it.",
        fits: (learner, mate) => !mate && /x/.test(learner[0]!.san),
    },
    {
        theme: "enPassant",
        idea: "En passant: a pawn that moves two squares can still be taken as if it had moved one.",
        fits: (learner) => learner.some(isEnPassant),
    },
    {
        theme: "pin",
        idea: "A pin: an enemy piece can't leave its line, because its king stands behind it.",
        fits: (_, _mate, all) => !hasExchange(all),
    },
    {
        theme: "sacrifice",
        idea: "A sacrifice: material goes first, because what follows is worth more.",
    },
    // General ideas
    {
        theme: "quietMove",
        idea: "A quiet move: no check and no capture, but it prepares something hard to stop.",
    },
    {
        theme: "attackingF2F7",
        idea: {
            white: "An attack on f7, the weak square next to the uncastled king.",
            black: "An attack on f2, the weak square next to the uncastled king.",
        },
        fits: some(/x[a-z]?f[27]/),
    },
    { theme: "mateIn1", idea: "Checkmate in one.", fits: mateIn(1) },
    { theme: "mateIn2", idea: "Checkmate in two.", fits: mateIn(2) },
    { theme: "mateIn3", idea: "Checkmate in three.", fits: mateIn(3) },
    { theme: "mateIn4", idea: "Checkmate in four.", fits: mateIn(4) },
    {
        theme: "exposedKing",
        idea: "An exposed king: with no pawns in front of it, it has nowhere to hide from checks.",
        fits: twoChecks,
    },
    {
        theme: "kingsideAttack",
        idea: "A kingside attack: the pieces go straight for the king there.",
        fits: twoChecks,
    },
    {
        theme: "queensideAttack",
        idea: "A queenside attack: the pieces go straight for the king there.",
        fits: twoChecks,
    },
    {
        theme: "advancedPawn",
        idea: "An advanced pawn: deep in the enemy position, it is a threat of its own.",
        fits: some(/^([a-h]x)?[a-h][1278]/),
    },
];

function isEnPassant(s: PuzzleStep): boolean {
    const target = s.fenBefore.split(" ")[3]!;
    return target !== "-" && /^[a-h]x/.test(s.san) && s.uci.slice(2, 4) === target;
}

// The learner takes something and is taken back at once. Lichess also tags a trapped piece or a
// pin after Nxg6 hxg6 Qxh8, where the idea is the opened line.
function hasExchange(all: PuzzleStep[]): boolean {
    return all.some(
        (s, i) =>
            i % 2 === 1 && s.san.includes("x") && all[i + 1]?.uci.slice(2, 4) === s.uci.slice(2, 4),
    );
}

// The mated king's surroundings. `own(up, along)`: it has a piece of its own that many ranks and
// files away. `from`: the same offset for the piece that mates. null: not a mate.
type MatedKing = { own: (up: number, along: number) => boolean; from: [number, number] };
function matedKing(learner: PuzzleStep[]): MatedKing | null {
    const mating = learner[learner.length - 1]!;
    if (!mating.san.endsWith("#")) return null;
    const white = mating.color === "white";
    const ranks = mating.fenAfter
        .split(" ")[0]!
        .split("/")
        .map((r) => r.replace(/\d/g, (n) => " ".repeat(Number(n))))
        .reverse(); // index 0 is rank 1
    const rank = ranks.findIndex((r) => r.includes(white ? "k" : "K"));
    const file = ranks[rank]!.indexOf(white ? "k" : "K");
    const pieces = white ? /[qrbnp]/ : /[QRBNP]/;
    return {
        own: (up, along) => pieces.test(ranks[rank + up]?.[file + along] ?? ""),
        from: [Number(mating.uci[3]) - 1 - rank, "abcdefgh".indexOf(mating.uci[2]!) - file],
    };
}

// Lichess also counts the attacker's own pieces next to the king; our sentence says the king's.
function isEpaulette(learner: PuzzleStep[]): boolean {
    const king = matedKing(learner);
    if (!king) return false;
    const { own } = king;
    return (own(0, -1) && own(0, 1)) || (own(-1, 0) && own(1, 0));
}

// The queen stands right next to the king on its file or rank, and the king's own pieces fill the
// two squares diagonally behind it.
function isSwallowtail(learner: PuzzleStep[]): boolean {
    const king = matedKing(learner);
    if (!king || !matedBy("Q")(learner, true)) return false;
    const [up, along] = king.from;
    if (Math.abs(up) + Math.abs(along) !== 1) return false;
    return king.own(-up + along, -along + up) && king.own(-up - along, -along - up);
}

// The theme that names a puzzle's idea, and our sentence for it; null when none applies.
export function ideaOf(
    themes: string[],
    steps: PuzzleStep[],
    side: Side,
): { theme: string; idea: string } | null {
    const learner = steps.filter((s) => s.color === side);
    const last = learner[learner.length - 1];
    if (!last) return null;
    const mate = last.san.endsWith("#");
    const hit = PUZZLE_THEMES.find(
        (t) => themes.includes(t.theme) && (t.fits?.(learner, mate, steps) ?? true),
    );
    if (!hit) return null;
    return { theme: hit.theme, idea: typeof hit.idea === "string" ? hit.idea : hit.idea[side] };
}
