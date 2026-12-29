// The shapes the content build produces (src/build.ts) and the web app reads.
// Field meanings and the PGN authoring rules: docs/decisions/content.md.

export type Side = "white" | "black";
export type Level = "beginner" | "intermediate";
export const LEVELS: readonly Level[] = ["beginner", "intermediate"];

export type Arrow = { from: string; to: string; color: ArrowColor };
export type Highlight = { square: string; color: ArrowColor };
// PGN's [%cal]/[%csl] colour letters: Green, Red, Yellow, Blue.
export type ArrowColor = "G" | "R" | "Y" | "B";

export type Step = {
    ply: number; // 1-based: ply 1 is White's first move
    san: string;
    uci: string;
    color: Side; // who made this move
    fenBefore: string;
    fenAfter: string;
    comment: string | null;
    arrows: Arrow[];
    highlights: Highlight[];
};

export type Line = {
    id: string; // url slug, unique within the opening
    name: string; // our name for it ("Main line", "Two Knights")
    intro: string | null; // the PGN comment before move 1
    plans: string; // [Plans] tag: what to aim for once the line ends
    catalogName: string; // from the Lichess catalog: the deepest named position the line reaches
    // The first ply at which the line reaches a position named after its opening family
    // (e.g. 3.Bc4 for the Italian): the position that "is" the opening.
    familyPly: number;
    // "main": a full lesson line. "sideline": a short lesson for an early deviation by the
    // opponent ([Kind "sideline"] in the PGN; see docs/decisions/content.md).
    kind: LineKind;
    // The first ply (1-based, like Step.ply) where this line leaves every main line of its
    // opening. 0 for main lines.
    branchPly: number;
    steps: Step[];
};

export type LineKind = "main" | "sideline";
export const LINE_KINDS: readonly LineKind[] = ["main", "sideline"];
// A sideline's maximum length, in learner moves.
export const SIDELINE_MAX_LEARNER_MOVES = 12;

export type Opening = {
    slug: string; // the PGN file name
    name: string;
    side: Side; // the side the learner plays
    level: Level;
    summary: string;
    ideas: string[];
    against: "e4" | "d4" | "other" | null; // for Black: White's first move it answers
    order: number;
    lines: Line[];
};

export type CatalogEntry = {
    name: string;
    moves: string; // "1. e4 c6 2. d4 d5"
    epd: string; // position after the last move
    plies: number;
};

// --- Puzzles (docs/decisions/content.md): tactics from games in an opening, chosen from the
// Lichess puzzle database (CC0) by scripts/fetch-puzzles.ts and checked by src/build-puzzles.ts.

export type PuzzleLevel = "easy" | "medium" | "hard";
export const PUZZLE_LEVELS: readonly PuzzleLevel[] = ["easy", "medium", "hard"];
export const PUZZLES_PER_LEVEL = 10; // of each level, for every opening

export type PuzzleStep = {
    san: string;
    uci: string;
    color: Side; // who makes this move
    fenBefore: string;
    fenAfter: string;
    // The last step only, when it's checkmate: every move that mates here (its own included),
    // sorted. All of them are accepted.
    mates?: string[];
    // The iPhone's JSON only, on the learner's steps: every legal move, sorted.
    legal?: string[];
    // The iPhone's JSON only, beside `mates` when it lists more than this step's own move: how each
    // other mate is written and the position after it, by uci. The app never plays a move itself.
    otherMates?: Record<string, { san: string; fenAfter: string }>;
};

export type Puzzle = {
    id: string; // the Lichess puzzle id, unique across the app
    slug: string; // the opening it belongs to
    level: PuzzleLevel;
    rating: number; // Lichess's difficulty rating
    idea: string; // our own sentence about the tactic (src/puzzle-themes.ts)
    gameUrl: string; // the Lichess game it comes from
    // Step 0 is the opponent's move that sets the puzzle up; then the learner and the opponent
    // alternate, and the last step is the learner's. The learner always plays the opening's side.
    steps: PuzzleStep[];
};
