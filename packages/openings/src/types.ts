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
