# Design system & UI

Scope: `apps/web/components/**`, `apps/web/app/globals.css`, landing page.

- **Users choose the theme; Forest is the default** (the owner's pick). Forest is the original green felt, walnut and brass look. Purpleheart & Boxwood, Tournament (the light theme), Ebony & Maple and Rosewood are the alternatives. (themes commit)
- **One semantic token set, one CSS block per theme.** Components never name a theme colour (`text-primary`, not `text-gold`), so a new theme needs no component changes. (themes commit)
- **`check-themes` enforces WCAG AA (4.5:1) text contrast and a readable board in every theme**, and that the CSS and `THEMES` agree. The light theme is the one that's easiest to get wrong. (themes commit)
- **The boot script is generated from `THEMES`** and runs before paint, so a reload never flashes the default. It accepts only known ids. (themes commit)
- **The theme config and the runtime hooks are separate files.** The root layout is a server component, and importing a module that uses `useSyncExternalStore` there fails the build. (themes commit)
- **Concept: an annotated chess book that plays itself** (experience pass). The landing hero is a real lesson that plays itself and then hands the visitor c3 to play: the product, shown rather than described. It's the one orchestrated motion on the site. (experience commit)
- **Newsreader replaces Cormorant** (owner's pick). Explanations are the most-read text, and Cormorant is too thin at reading sizes. Newsreader's optical sizes cover 56px headings and 20px prose in one family. Inter stays for UI. (experience commit)
- **Figurines are drawn from react-chessboard's own piece set**, not a symbol font. Unicode chess glyphs render differently on every OS (and some as emoji), and a font would be an extra download. The pieces render as solid silhouettes in the text colour; plain SAN is in `aria-label`. (experience commit)
- **No gradients (owner's rule), enforced by `check-themes`.** Depth comes from the wooden board frame and its single shadow. Cards are flat, with hairline borders. Hint dots are elements, not radial gradients. (experience commit)
- **Openings are shelves of rows, not a card grid.** A repertoire is built as one for White, one against 1.e4 and one against 1.d4, so the page is organised that way. Each row leads with a thumbnail of the opening's key position (`familyPly`, derived in the content build). (experience commit)
- **Sound is on by default** (owner's pick) but synthesised, quiet and short, and only starts after a gesture. One toggle in the header mutes it everywhere. (experience commit)
- **Board squares and frame come from the theme** (`--square-*`, `--frame*`). The last move and selection use the accent through `color-mix`. A dot marks a legal quiet move and a ring marks a capture. (themes commit)
- **SVG arrows can't use `var()`** (presentation attributes), so the hint arrow reads the computed accent via `useThemeColor`. Green and red arrows and flashes stay fixed: they mean "good" and "danger" in every theme. (themes commit)
- **Lesson colours:** the learner's own moves use the theme accent (`text-primary`) everywhere (move list, step heading). Lesson arrows use PGN letters: G green for our idea, R wine red for danger, Y the theme accent for the drill hint, and B blue. Drill feedback flashes the target square green or red. Green and red stay semantic and aren't re-coloured to the theme. (pivot commit)
- **Learn and drill share one layout:** the board on the left, then an explanation card and the move list on the right. On phones they stack, board first. The wordmark text hides below `sm` so the three nav links fit at 375px. (pivot commit)
- **Gotcha: `useEffect(() => el.scrollIntoView())` warns in new Chrome.** `scrollIntoView` now returns a Promise, so write effects with braces. (Phase 1a commit)
- **Openings filters are segmented radio groups** ("Play as", "Level"). Each option shows how many openings it would leave, and options that would leave none are disabled. The choice lives in the URL (`?side=&level=`), not localStorage, because it's a view rather than progress, and the URL makes it shareable and lets Back restore it. (filters commit)
- **No ECO codes in the UI.** Lines show their full Lichess name only, and Explore searches by name. (wave 1 commit)
