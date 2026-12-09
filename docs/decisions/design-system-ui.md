# Design system & UI

Scope: `apps/web/components/**`, `apps/web/app/globals.css`, landing page.

- **Classic Club, dark-only** (owner's pick, Phase 1a). Felt green background, walnut cards, cream text, brass for accents and money, wine red for errors. The tokens are in `apps/web/app/globals.css`. (Phase 1a commit)
- **Fonts: Cormorant Garamond for display only, Inter for everything else.** Clocks and money use `tabular-nums`. (Phase 1a commit)
- **Board: cream light squares and walnut dark squares, last move and selection in brass**, a dot for a legal quiet move and a ring for a capture. The board sits in a walnut frame (`shadow-board`). (Phase 1a commit)
- **Practice is always labelled.** Every surface that shows money in guest mode says "Practice", so nobody mistakes a demo amount for a real one. (Phase 1a commit)
- **Gotcha: `useEffect(() => el.scrollIntoView())` warns in new Chrome.** `scrollIntoView` now returns a Promise, so write effects with braces. (Phase 1a commit)
