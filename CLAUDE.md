# Chesshouse

**Learn modern chess openings one move at a time.** Each opening is a set of lines.

- **Learn:** a guided walkthrough explains **why** each move is played.
- **Drill:** the learner plays their side from memory while the app answers.
- **Review:** spaced repetition (FSRS) brings each line back just before it would be forgotten.
- **Analysis:** a free board that reads a diagram from a picture (a chess book, a screenshot), names positions from the Lichess openings catalog, and links to our lessons.

A website and a native iPhone app. The product name is **Chesshouse** for now; a rename is an open question. Until December 2026 this repo was a real-money head-to-head chess platform. That code is recoverable from commit `9804e55`, and none of it is live.

This file is the **single source of truth** for what Chesshouse is, its stack, and how we work on it. Read it top to bottom before doing anything.

---

## Non-negotiables

1. **Every move in every lesson is legal, and the build proves it.** Lesson content is annotated PGN, checked move by move with chess.js at build time. `check-openings` fails on any illegal move, missing explanation, bad tag or bad arrow, and on any line that never passes through its claimed opening in the Lichess catalog.
2. **Every move the learner plays is explained.** If an explanation is missing, the build fails, not the lesson.
3. **The content is ours or public domain.** Opening names come from `lichess-org/chess-openings` (CC0). Explanations are our own writing. Never paste annotations from books, courses or other sites.
4. **No GPL code in the shipped app.** That rules out `chessground` and Stockfish/WASM in the client. Check the licence before adding any dependency (`pnpm licenses list`).
5. **Learner state (progress and the starred repertoire) goes through `apps/web/lib/progress.ts` only.** No other file touches localStorage or FSRS cards. Its account sync lives in `lib/progress-sync.ts`, which only `progress.ts` imports. In the iPhone app the twin is `Progress/ProgressStore.swift` (+ `ProgressRules` and `RepertoireDrill`, sync in `ProgressSync.swift`); `progress.ts`, `lib/repertoire-drill.ts` and `lib/game-insights.ts` stay the reference (Swift twin `Games/GameInsights.swift`), and the Swift tests must reproduce `fixtures/progress-vectors.json` exactly.
6. **Chess rules are called only from `packages/shared/src/chess.ts`.** Never import chess.js anywhere else. In the iPhone app, lessons and drills never use Swift chess rules: the content build precomputes every legal learner move (`legal`) through `chess.ts`. Swift rules serve only the free Analysis board (`Analysis/BoardPosition.swift`) and the game viewer (`Games/GameReplay.swift`: recorded games and Lichess's evaluation lines), and must match chess.js on the vectors.
7. **Every table has row-level security, and the app never uses the service-role key.** A user reads and writes only their own rows; `check-rls` proves it on every `pnpm check`.

## Stack (authoritative — update here when it changes)

- **Monorepo**: pnpm workspaces + Turborepo:
    - `apps/web`: the site.
    - `apps/ios`: the native iPhone app (Xcode; no Turbo tasks; CI runs its unit tests on Linux).
    - `packages/openings`: content, the content build and the Lichess catalog.
    - `packages/shared`: the chess.js wrapper.
    - `packages/scan`: the diagram reader.
- **Web**: Next.js (App Router) + React 19 + TypeScript (strict) + Tailwind v4 + shadcn/ui (`apps/web/components.json`). Every opening and line page is **statically generated** at build time. Hosted on Vercel.
- **Board**: `react-chessboard` (MIT), loaded client-only. Supports tap or drag, legal-move hints, the promotion picker, lesson arrows and highlights, and drill feedback flashes.
- **Rules engine**: `chess.js` (BSD-2) through `packages/shared/src/chess.ts`.
- **Lesson format**: one annotated PGN file per opening, parsed by `@mliebelt/pgn-parser` (Apache-2.0) at build time into typed JSON. Comments carry the explanations, and `[%cal]`/`[%csl]` carry the arrows and highlights.
- **Spaced repetition**: `ts-fsrs` (MIT), one card per line.
- **Progress**: browser localStorage behind `lib/progress.ts`, always. When signed in, it is also synced to Supabase (local-first; merged line by line on sign-in).
- **Accounts** (optional): Supabase Auth, an emailed 6-digit code (`verifyOtp`, the same on the web and the iPhone), entirely in the browser so every page stays static. Tables `line_progress` and `learner` in `supabase/migrations/`, RLS own-rows-only. Without the two `NEXT_PUBLIC_SUPABASE_*` env vars the site is guest-only and works exactly the same.
- **PWA**: installable and offline. `app/manifest.ts`, icons drawn with `next/og` (`app/icon.tsx`, `app/apple-icon.tsx`, `app/icons/[name]/`, shared code in `lib/app-icon.tsx`), and a hand-written service worker, `public/sw.js` (no dependency). Visited pages and the starred openings (every line) work offline; anything else shows `/offline`. `lib/pwa.ts` is the only module that talks to the worker or the install prompt; the install option is in the Board and theme dialog. **Bump `VERSION` in `sw.js` whenever its logic changes.** The worker registers only in production builds.
- **Share previews**: Open Graph cards (1200×630) drawn at build with `next/og` in the Dark, Walnut and Classic look, through `opengraph-image.tsx` routes for the site, each opening, and each line's learn and drill pages. Every page's share metadata goes through `lib/share.ts` (`shareMetadata`; Next replaces a parent's whole `openGraph`, image included, so pages list their card explicitly). Bump `OG_VERSION` there when the cards' look changes. Fonts are vendored WOFFs in `apps/web/assets/og/` (OFL).
- **iOS app** (`apps/ios`): native SwiftUI, iOS 26+ (Liquid Glass), SPM deps `supabase-swift` and `swift-fsrs` (MIT); the Xcode project uses synchronized folders, so new Swift files need no project edits. Everything single-source is generated by `pnpm --filter @chesshouse/ios generate` (`scripts/export-ios.ts`, all git-ignored): the lessons with `legal` moves, `Theme.generated.swift` from `globals.css`/`theme-config.ts`, the piece sets as vector assets with licences, the Supabase config from the same env vars (absent → guest-only), and the parity vectors. Run it after every content, theme or piece change. Tabs: Openings, Review, Games (only while Your games is on), Analysis and Search (iOS 26's search role); Settings is a sheet from the profile button. A first run stars a starter repertoire (iPhone only). CoreSpotlight is an Apple framework (no licence question). Sign-in is an emailed 6-digit code, as on the web (the Supabase templates carry `{{ .Token }}`; Email OTP Length 6). Contract and layout: `apps/ios/CONTRACT.md`; running it: `apps/ios/README.md`. Never commit a `DEVELOPMENT_TEAM` Xcode adds.
- **Your games**, the Games section (`/games`, the iPhone's Games tab; flagged off until Chess.com agrees in writing: `NEXT_PUBLIC_CHESSCOM_GAMES`): a learner links a Chess.com username (synced on the learner row, `learner.chesscom`); their whole public history is read from Chess.com's Published-Data API **only** by `lib/chesscom.ts` (browser; finished months cached in IndexedDB) and `Games/ChessComClient.swift` (month files in Caches); requests are serial, and no PGN is stored or synced, compared with our lines as SAN text (`lib/game-insights.ts`, no chess rules), and the moves they keep leaving on lines they've studied become trouble spots (`withGameHoles`). Each game is named from the Lichess catalog (`lib/opening-names.ts`, the static `/data/catalog`), and the viewer's best moves are our line's move, then Lichess cloud evaluations read **only** by `lib/cloud-eval.ts` (300 positions cached in localStorage `chesshouse.evals.v1`) / `Games/CloudEvalClient.swift` (no engine of ours; serial, a 429 pauses a minute), judged by `lib/move-verdict.ts` (Swift twin `MoveVerdict.swift`). No Chess.com branding. Apply the `chesscom` migration before deploying (sync selects the column).
- **Analysis and its diagram reader** (`/analysis`, the iPhone's Analysis tab; `/explore` redirects): `packages/scan` finds the board's corners, flattens it and names each square with a small network run in our own code (began as fenshot's, MIT, `model/`; trained further on old books, `train/`). Swift twin: `Scan/`. **The picture never leaves the device and is never saved**; the user always checks the read. `lib/scan.ts` (a Web Worker) is the only web module that reads pictures; the weights are fetched on the first scan from `/data/scan/<MODEL_VERSION>.bin`. No engine or evaluation (owner's choice).
- **Later**: move statistics or an engine in Phase D, after a licence decision.

## Repository conventions

**When you change a convention, update this section in the same commit.**

- **Package manager**: `pnpm` (pinned in `packageManager`; `corepack enable` installs it). Reject other lockfiles.
- **Formatting**: 4 spaces, print width 100, Prettier (`.prettierrc.json`) + `.editorconfig`. `pnpm format` / `pnpm format:check`; Swift uses the same widths through `xcrun swift-format` (`apps/ios/.swift-format`).
- **TypeScript**: strict plus `noUncheckedIndexedAccess`, from `tsconfig.base.json`. `scripts/tsconfig.json` covers the check scripts (Node types), and `pnpm typecheck` checks them too, so editor errors there fail CI. The packages ship TS source, and `apps/web` transpiles them (`transpilePackages`).
- **Content** (full rules in `docs/decisions/content.md`):
    - **Files.** `packages/openings/content/<slug>.pgn`, one game per line. The first game carries the opening's tags: `Opening`, `Side`, `Level`, `Order`, `Family`, `Summary`, `Ideas`. Every game carries `Line` and `Plans`. A **sideline** (a short lesson for an early deviation by the opponent) is a game appended with `[Kind "sideline"]`; it may carry its own `[Family]` when it leaves the opening before its defining position.
    - **Moves.** Main line only, with no variations. A line ends on the learner's move. A sideline is at most 12 learner moves and must leave every main line on an opponent move (`branchPly`, derived).
    - **Comments.** Every learner move has a `{comment}` of 1-3 sentences that says _why_. A repeated move from the same position may inherit its comment from an earlier line.
    - **Derived data.** Full Lichess names are derived, never typed in. ECO codes are not used anywhere.
    - **Theory.** Moves are checked against the Lichess Masters database with `pnpm audit:theory` (manual, needs network), which writes `docs/content-audit.md`. A flagged move is fixed, or kept with a second reputable source recorded there.
    - **Building.** `pnpm content` rebuilds `packages/openings/generated/*.json` (gitignored). `dev`, `build` and `typecheck` run it first through Turbo.
- **Keep lesson data out of client bundles.** `"use client"` files import only `@chesshouse/openings/keys` (`lineKey`), `import type` from `@chesshouse/openings`. Importing `@chesshouse/openings` or `@/lib/summaries` pulls in every lesson. Server pages pass a component exactly the line or summaries it needs. Pages that learn only in the browser which lines they need (`/review`, `/review/repertoire`) fetch them from the static `/data/openings/<slug>` route through `lib/opening-lines.ts`. Only `/analysis` and the static `data/catalog` route import `@chesshouse/openings/catalog`.
- **Hydration**: progress (`useProgress`) and time (`useNow`) are empty or null on the server and on the first client render. Anything due-dependent renders after mount.
- **Themes**: three separate choices, made in the header's "Board and theme" dialog (palette button):
    - **Appearance**: Dark (the default; warm charcoal with brass), Light (cool white with deep bronze), or System (follows the OS, live).
        - **Surface ladder** in each mode: background → card → muted → secondary, each visibly distinct; a hover goes one step up where there is one. Popover (menus, dialogs) is a step above card in Dark and equal to card (white) in Light; controls inside it sit on muted.
        - **`text-faint-foreground`** is for readable but de-emphasised text (upcoming moves, counts, disabled labels), not `opacity-*` (a disabled button or input may still use `opacity-50`). `bg-overlay` is the dialog scrim.
        - **Tailwind `dark:` follows the site's mode, not the OS** (`@custom-variant dark` in `globals.css`).
    - **Board**: flat-colour boards (Walnut is the default; Tan, Green, Blue, Slate, Purpleheart, Ebony & Maple, Rosewood). Each sets the squares, the frame, the hint ink and `--board-highlight` (last move, selection, drop target, Y arrow).
    - **Pieces**: SVG piece sets in `apps/web/public/pieces/<id>/` (Classic is the default). **Only licences that allow commercial use without copyleft or share-alike** (MIT, BSD, Apache-2.0, CC0, CC BY). Every set has a `LICENSE` in its folder, and the dialog credits the chosen set.
    - **Where they live.** All three are data attributes on `<html>`:
        - `data-theme="light"`: Dark is `:root` in `app/globals.css`, Light overrides the **same** semantic variables.
        - `data-board="<id>"`: one block each in `globals.css`.
        - `data-pieces="<id>"`: one block each in `app/pieces.css`, holding `--piece-wK` … `--piece-bP` as `url()`s.
        - Board and piece blocks aren't tied to `<html>`, so any element previews one (`<div data-board="blue">`).
    - **Components use semantic utilities only** (`bg-card`, `text-primary`, `text-foreground`, `text-success`, …), never a theme's colour names. The learner's own moves are `text-primary`.
    - **State.** `lib/theme-config.ts` holds `MODES`, `BOARDS`, `PIECE_SETS` (with credits) and the pre-paint boot script, with no React, so the root layout can import it. `lib/theme.ts` is the only runtime module (`setMode`/`useMode`/`useResolvedMode`, `setBoard`/`useBoard`, `setPieces`/`usePieces`, `useThemeColor`). The choices are saved to localStorage `chesshouse.theme`, `chesshouse.board` and `chesshouse.pieces`. The boot script migrates the old five-theme values.
    - **No flash on load.** The boot script in `<head>` sets all three attributes before paint. `<html suppressHydrationWarning>`.
    - **Pieces are drawn from the CSS variables** (react-chessboard's `pieces` option, `MiniBoard`, the promotion dialog), so server HTML and every board follow the choice. Move notation (`figurine.tsx`) keeps the Classic silhouettes on purpose.
    - **Adding a board or piece set** = a CSS block + a list entry (a piece set also needs its 12 SVGs and a `LICENSE` in `public/pieces/<id>/`) + passing `check-themes`.
    - **Concept: an annotated chess book that plays itself.** The landing page's teaching board is the one memorable moment; everything else is quiet, typographic and flat.
    - **Fonts.** **Newsreader** (`font-display` and `font-serif`, optical sizes) is used for headings and for every move explanation (about 20px, 1.6 line height, at most 60ch). **Inter** (`font-sans`) is for UI, with `tabular-nums` for counts.
    - **Figurine notation.** Moves are shown as ♘f3, not Nf3: `<Move>` and `<MoveLine>` in `components/figurine.tsx` draw the Classic set (react-chessboard's `defaultPieces`) whatever set the board uses, as a solid silhouette in the text colour, with plain SAN for screen readers.
    - **Flat only: no CSS gradients anywhere** (owner's rule; `check-themes` enforces it). Cards have a hairline border, not a shadow; only the board and the phone's floating glass tab bar cast a shadow (the iPhone app's board too). Board hint dots and rings are elements (`squareRenderer`), not gradients.
    - **No template chrome:** no all-caps or tracked labels, no middle-dot meta strings, no monospace, no "→" on buttons, no single accented word in headlines, numbering only for real sequences, lists as rows rather than identical cards. Copy is sentence case, with plain verbs that stay the same through a flow ("Drill again", "Back to the Italian Game").
    - **Phones** (below `sm`): the sections are a floating glass tab bar (a capsule `--tabbar-offset` above the bottom edge), and the body keeps `--bottom-nav` of room for it (`viewport-fit=cover`, safe-area insets). Lesson boards use the `lesson-board` utility, which shrinks the board below `lg` so the board, its controls and the first lines of text fit one screen. Tap targets are at least 44px on phones. The phone look is app-like: lists sit in rounded card groups (`card-group`, still rows with hairline dividers), the header and tab bar are Liquid Glass (`glass`, `glass-float`: a translucent `--glass` tint, blur, a bright top edge on the tab bar; no refraction, no gradients; `check-themes` keeps labels AA over any board), and the active tab has a pill. Controls press down on tap (`press`, off with reduced motion). On touch screens scrollbars are hidden (the iPhone app hides scroll indicators app-wide, `AppearanceRoot`), controls and the board aren't selectable, and there's no tap highlight;
    - **Motion:** one orchestrated moment on the site, the teaching board's self-play (the iPhone app's is its launch king, `LaunchKing.swift`). Every other animation answers the user: `animate-fade-in` when an explanation changes, `animate-shake` plus `navigator.vibrate` on a wrong drill move, `animate-inlay` (a single frame flash) on a perfect drill. `prefers-reduced-motion` turns all of them off, and the teaching board then waits for "Next move".
    - **Sound:** `lib/sound.ts` is the only sound module. WebAudio synthesises a wooden "tock" (a capture sounds fuller, a wrong move gives a low thud), so there are no audio files. It's on by default, toggled in the header and saved to localStorage `chesshouse.sound`. The `AudioContext` starts only after a user gesture. The board plays a sound on every position change.
    - **Board colours** in `components/board/board.tsx` follow the board theme through CSS variables. Arrows are SVG attributes, where `var()` doesn't resolve, so the Y (hint) arrow reads the computed `--board-highlight` through `useThemeColor`. G (our idea, green) and R (danger, red) stay fixed in every theme because their colour carries meaning.
    - **shadcn.** The primitives in `components/ui/` are generated, and `cn` comes from `@/lib/utils`. The shadcn CLI once resolved `cn` to an unrelated npm package, so check its output.
- **Directory shape**:
    - `apps/web/public/pieces/<id>/`: one SVG per piece (`wK.svg` … `bP.svg`) plus the set's `LICENSE`. `apps/web/app/pieces.css`: the piece-set blocks.
    - `apps/web/app/` routes:
        - `/` (landing)
        - `openings/` (catalog with filters)
        - `openings/[slug]/` (overview + lines)
        - `openings/[slug]/[line]/learn/`
        - `openings/[slug]/[line]/drill/`
        - `review/` (due queue) and `review/repertoire/` (repertoire drill: the opponent picks a starred line)
        - `games/` (Your games: record, what to work on, every game) and `games/game?id=` (one on the board)
        - `analysis/`
        - `offline/` (what the service worker shows for a page that isn't saved)
        - `sign-in/` (emailed-code sign-in, client-side)
        - `data/openings/[slug]` (static JSON: one opening's full lessons, fetched by review pages), `data/book` (every line's SAN and UCI moves, for Your games), `data/catalog` (the Lichess names by position) `data/scan/[file]` (the reader's weights) and `data/licences/` (their notice)
    - `apps/web/components/`:
        - `board/`: `board.tsx`, plus `lazy-board.tsx`, which wraps it with `ssr: false` and adds the wooden `BoardFrame`, and `mini-board.tsx` (static SVG thumbnails).
        - `landing/`: `teaching-board.tsx` (the self-playing hero lesson) and `welcome-back.tsx` (due count and "Continue" for returning visitors).
        - `lesson/`: `learn-view.tsx` (with narration), `drill-view.tsx` (full drills and trouble-spot practice), `drill-page.tsx` (reads `?from=` after mount), `move-list.tsx`, `ply-ticks.tsx`.
        - `openings/`: `repertoire.tsx` (three shelves, filters and "Show more"), `repertoire-panel.tsx` (the learner's starred openings in three slots), `star-button.tsx`, `opening-row.tsx`, `line-list.tsx`.
        - `review/` (`review-view.tsx`, `repertoire-drill.tsx`), `games/` (`your-games.tsx` with `games-record.tsx`, `work-on.tsx`, `game-row.tsx`; `game-viewer.tsx` with `game-header.tsx`, `eval-graph.tsx`, `eval-bar.tsx`, `best-moves.tsx`, `position-note.tsx`, `game-moves.tsx`, `judgements.ts`, `use-evals.ts`; Newer/Older: `game-order.ts`, `neighbours.ts`, `use-neighbours.ts`; `game-text.tsx`, `soft-button.tsx`), `analysis/` (the free board, the check screen, corner picker and position editor; the catalog loads after first paint), `figurine.tsx`, `site-header.tsx`, `bottom-nav.tsx` (the phone tab bar), `pwa-register.tsx` (registers the worker, saves starred openings offline), `sound-toggle.tsx`, `theme-picker.tsx`, `wordmark.tsx`, and `ui/` (shadcn).
    - `apps/web/lib/`:
        - `progress.ts`: THE progress module. FSRS, storage, `useProgress`, merge rules. `progress-sync.ts`: its private Supabase mirror.
        - `account.ts`: THE auth module (`useAccount`, sign-in code, sign-out). `supabase/client.ts`: the lazy browser client (null when unconfigured).
        - `repertoire-drill.ts`: pure line picking and branch matching for the repertoire drill.
        - `game-insights.ts`: pure analysis of a learner's games against our lines; `game-replay.ts`: a game's SAN into positions (Swift twin `Games/GameReplay.swift`); `chesscom.ts`: THE only module that calls Chess.com; `cloud-eval.ts`: THE only module that calls Lichess; `move-verdict.ts`: pure move verdicts from evaluations; `opening-names.ts`: Lichess names for a game's positions.
        - `analysis.ts`: the Analysis board's rules (Swift twin `Analysis/AnalysisLine.swift`); `analysis-session.ts`: its sessionStorage; `scan.ts` + `scan.worker.ts`: THE module that reads pictures; `position-edit.ts`, `corners.ts`: the position editor's and corner handles' rules.
        - `status.ts`: status wording, per-opening progress.
        - `summaries.ts`: server only, light lesson summaries.
        - `sound.ts`: THE sound module.
        - `theme-config.ts` (appearance, board and piece-set lists, boot script) and `theme.ts` (runtime switching).
        - `opening-lines.ts`: fetches lessons on demand (`useOpeningLines`).
        - `king-paths.ts`: the mark's SVG paths (data only).
        - `pwa.ts`: THE service-worker and install-prompt module. `app-icon.tsx`: the app icon drawing (server only).
        - `share.ts`: share metadata, card size and alt text (data-free). `og-card.tsx` and `og-board.tsx`: the share cards (server only; only the `opengraph-image` routes import them).
        - `nav.ts`: the sections (Games only while its flag is on), shared by the header and the bottom tab bar.
        - `use-now.ts`.
    - `packages/openings/`:
        - `content/*.pgn`
        - `data/lichess/*.tsv` (CC0, vendored)
        - `src/build.ts`: parse, validate, derive names; the CLI writes `generated/` (and `generated/app/openings.json` for the iPhone app, via `src/app-json.ts`).
        - `src/types.ts`
        - `src/index.ts`: the lessons.
        - `src/catalog.ts`: the Lichess catalog, `nameOf(epd)`.
        - `src/keys.ts`: data-free.
    - `packages/shared/src/chess.ts`
    - `packages/scan/`: `src/` (`quad.ts` finds and flattens, `net.ts` runs the networks, `read.ts` decides), `model/` (weights + licence), `train/`. `fixtures/scan/`: test pictures (public-domain books, drawn pages) and expected reads.
    - `apps/ios/`: `Chesshouse/` (`App/`, `Content/`, `Progress/`, `Board/`, `Screens/`, `Account/`, `Notify/`, `Games/`, `Analysis/`, `Scan/`, `Design/`, `Resources/`), `ChesshouseTests/` (unit tests, run through `Package.swift`; the portable files it compiles are listed there), `ChesshouseUITests/`, `CONTRACT.md`.
    - `scripts/check-*`: the gates (see Checks); `scripts/lib/theme-css.ts` (the CSS parser and colour maths, shared with `export-ios.ts`); `scripts/gen-progress-vectors.ts` and `gen-analysis-vectors.ts` (`pnpm vectors` rewrites `fixtures/`). `docs/decisions/`: the decision log. `docs/roadmap.md`: the phases.
- **Env vars**: `.env.example` is the authoritative list (tracked through a `!.env.example` exception to the `.env*` ignore). None need setting by hand; `VERCEL_PROJECT_PRODUCTION_URL` comes from Vercel (and is listed in `turbo.json`'s build `env`, or strict env mode hides it). Add a key there in the same commit that reads it.
- **Checks** (CI and Husky `pre-push`): `pnpm format:check`, then `pnpm typecheck`, then `pnpm check`, then `pnpm build`. Turbo never prunes its local cache (`.turbo/cache`, one `.next` tarball per build); `pnpm clean:cache` clears it. `pnpm check` runs seven checks:
    - **`check-claude-md-size`**
    - **`check-openings`**:
        - all content builds cleanly
        - every learner move is explained
        - the Lichess catalog loads
        - every line has a kind and a branch ply; a valid sideline (with and without its own `[Family]`) builds with the right `branchPly`
        - it then breaks a copy of the content on purpose (an illegal move, a missing comment, a bad arrow, a missing tag, a wrong family, and for sidelines: an unknown kind, a duplicate of a main line, one that only continues a main line, two identical sidelines, a wrong family, too long, a family tag on a main line, a sideline first, a branch on the learner's move) and confirms each is caught
        - the iPhone app's JSON: every learner step has a sorted `legal` that holds its own move (two mutations)
    - **`check-progress`** (fake clock):
        - grading
        - FSRS spacing grows on clean reviews and resets on a lapse
        - due ordering
        - the storage round trip
        - junk or unknown-version storage starts fresh
        - repertoire stars and their merge; the repertoire drill's line picking and branch matching
        - Your games: game replay (castling, en passant, promotion, pins, the en-passant FEN field), evaluation lines (king-takes-rook castling), move verdicts and eval text, opening names (deepest, transpositions), the record (best and worst opening) and each row's board, the viewer's claims (`judgements.ts`) and Newer/Older, movetext parsing, verdicts, summaries, holes becoming trouble spots once (`through`), the Chess.com link's merge; mutated copies must fail
        - trouble spots: misses add, two clean passes resolve, practice never reschedules, the later `trouble.at` wins a merge (an empty `spots` is a tombstone); 8 mutated copies of the rules must each fail
        - `fixtures/progress-vectors.json` matches what `progress.ts` produces now (stale → run `pnpm vectors`)
    - **`check-themes`**:
        - the CSS blocks match `MODES`, `BOARDS` and `PIECE_SETS`
        - WCAG AA text contrast in Dark and Light on every surface (and success/destructive); faint text at least 3:1 and fainter than muted; the `theme-color` hex hasn't drifted from the CSS
        - the surface ladder stays distinct, borders stay visible, and the overlay is translucent
        - every board defines all its variables, its squares contrast, and its highlight stands out from both squares
        - every piece set points at 12 existing files and has a `LICENSE`
        - no CSS gradients anywhere in `apps/web`
        - it breaks a copy of the CSS on purpose and confirms each breakage is caught
    - **`check-rls`** (in-memory Postgres via PGlite, no Docker):
        - every public table enables RLS and has a policy
        - a user reads and writes only their own rows; anonymous visitors get nothing
        - a stale push can't null the Chess.com link or move it back (the `learner` trigger)
        - it breaks a copy of the migrations on purpose (RLS off, an open read policy, a write without an owner check, a learner update without one, anon access, the Chess.com trigger missing) and confirms each is caught
    - **`check-version`**: `VERSION` is 1.xx and equals every `MARKETING_VERSION` in the Xcode project; five deliberate breakages are each caught
    - **`check-scan`**: the reader keeps its measured level on `fixtures/scan` with no wrong board unflagged, its network code matches the original models, `MODEL_VERSION` matches the weights, and the analysis vectors and reads are current; it breaks each on purpose

    CI then runs the iPhone app's `generate` and its unit tests on Linux (`swift test --package-path apps/ios`: the parity vectors, content, progress, sync, reminders). CI has no macOS runner; the UI tests need the simulator and run in Xcode. When CI passes on a push, the `promote` job merges it on (see Branches); a merge commit CI never tested is checked again before it's pushed.

    **"Done" means these passed, not that the code looks right.**

- **Version**: the root `VERSION` file (v1.xx, shared by the website and the iPhone app; shown in the Board and theme dialog and in the app's Settings). **Every change that ships (code, content or styles of either app) bumps it by 0.01 in the same commit**, in `VERSION` and in Xcode's `MARKETING_VERSION` (both build configurations); `check-version` keeps them equal. Docs-, CI- and test-only changes don't bump. After 1.99, ask the owner. On a merge conflict in `VERSION`, take the higher number plus 0.01.
- **Branches**: two long-lived branches, `dev` and `main`. A push to any other branch, once CI passes, is merged into `dev` and `main` is fast-forwarded to it by CI's `promote` job (`scripts/promote.sh`); a push to `dev` goes on to `main`. Never push to `main` directly. A conflict with `dev` fails the job: merge `dev` into your branch and push again.
- **Commits**: a one-line lowercase subject. Reasoning for non-obvious choices goes in the commit body.
- **Agents** (owner's standing request: **use teams of agents to help out**):
    - **Default to a team** for any feature or content change that touches more than a couple of files. Small, single-file fixes stay solo.
    - **Auditing.** When you don't know what a change will affect, audit first with up to 3 `Explore` agents, each with a narrow scope, each told to quote `file:line`.
    - **The team's shape:**
        1. **The lead writes the contract first**: shared types, lists, CSS variable names and function names, in the one file everyone imports. Teammates build against it in parallel.
        2. **Teammates split by FILE.** Name each one (`styles`, `board`, `settings`, …) and give it an explicit write scope. It edits only those files, lists errors it finds in other teammates' files without fixing them, and reports contract problems to the lead instead of changing the contract. Content splits naturally, one PGN per agent.
        3. **A fresh reviewer goes last.** It hasn't seen the work, checks the whole diff against the contract and CLAUDE.md, reports ranked findings with `file:line`, and edits nothing. For content, the reviewer checks every claim against the board and changes wording only.
        4. **The lead integrates:** fixes what the reviewer confirms, runs the gates, and drives the app in a browser (or the iPhone simulator).
    - **Brief teammates fully.** Each prompt gives the goal, the files it owns, the contract, and what "done" means. Tell them to run commands in the foreground and never wait on a Monitor (one agent stalled that way). Tell them not to start a dev server while the lead is testing.
    - **Verification.** An agent's report is evidence, not truth, so verify any claim you would act on, and run the checks yourself. Passing type checks don't prove a page works: the theme split's agents all passed `tsc` while the board showed no pieces, and only the lead's browser test caught it.

## Self-heal / self-improve rules

1. **Living-doc rule.** A change that alters the stack, a convention, an env var, the directory layout or a non-negotiable updates `CLAUDE.md` in the **same commit**. Without that, the change is incomplete.
2. **No silent drift.** If the code disagrees with this file, stop and resolve it by fixing one or the other, then carry on.
3. **Decision log.** For a non-obvious choice, put the reasoning in the **commit body**, then add a terse 1-3 line entry to the matching `docs/decisions/*.md` that names the rule and the commit. **Nothing gets appended to this file.**
4. **Keep it loadable.** `wc -c CLAUDE.md` must stay ≤ 35KB (`check-claude-md-size` enforces it). Measure bytes, not lines. Area detail belongs in `docs/decisions/` or next to the code.
5. **Capture surprises.** Vendor quirks and gotchas that apply project-wide go here or in `docs/decisions/`. Personal preferences go to Claude memory.
6. **Content correctness is never "small".** A new or edited line must pass `check-openings`. Any theory you're unsure of gets flagged to the owner in your summary instead of guessed. When you add a check, break the rule on purpose once to prove the check catches it.

## Open questions (intentionally undecided)

- Product name: keep "Chesshouse" or rename for a learning product
- Monetization: free, freemium (some openings free), or subscription
- Whether to add Google sign-in next to the emailed code (needs a Google Cloud OAuth client)
- Move statistics or engine evaluation: the Lichess explorer API terms vs. server-side Stockfish (GPL-3.0)
- Which openings come next

## Roadmap

**[docs/roadmap.md](docs/roadmap.md)**. Update it when a phase closes.

## Decisions

The decision log lives in `docs/decisions/`. Before you change an area, read its file:

- [Content](docs/decisions/content.md): `packages/openings/**`, PGN format, writing style, sources and licences
- [Learning](docs/decisions/learning.md): learn, drill and review behavior, FSRS, `lib/progress.ts`
- [Design system & UI](docs/decisions/design-system-ui.md): `apps/web/components/**`, `globals.css`
- [Auth & accounts](docs/decisions/auth-accounts.md): Supabase auth, progress sync, `supabase/migrations/**`
- [iOS app](docs/decisions/ios.md): `apps/ios/**`, `scripts/export-ios.ts`, the parity vectors
- [Infra, CI & tooling](docs/decisions/infra-tooling.md): `.github/**`, `.husky/**`, `scripts/**`, `turbo.json`, hosting
