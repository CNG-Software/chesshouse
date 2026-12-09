# Infra, CI & tooling

Scope: `.github/**`, `.husky/**`, `scripts/**`, `turbo.json`, hosting.

- **Static-first: no backend today.** Every opening and line page is pre-rendered at build time (`generateStaticParams`, `dynamicParams = false`), and the site can be hosted on Vercel with no server state. Supabase returns with accounts (Phase C). (pivot commit)
- **Lesson data is generated, not committed.** `packages/openings` `build` writes `generated/*.json` (gitignored). Turbo runs it before `dev`, `build` and `typecheck` (`dependsOn: ["^build"]`), and `check-openings` builds in memory. (pivot commit)
- **`react-chessboard` (MIT) over `chessground` (GPL-3.0).** A GPL dependency would force us to open-source the web app. The same rule keeps Stockfish out of the browser bundle until there's a licence decision. (Phase 1a commit)
- **Keep lesson data out of client bundles.** Client components import `@chesshouse/openings/keys` and `@/lib/labels` (data-free). Importing `@chesshouse/openings` itself pulls in every lesson. Only `/explore` loads the Lichess catalog (about 120KB gzipped). (pivot commit)
- **Root `package.json` is `"type": "module"`.** tsx compiles `scripts/*.ts` as CommonJS otherwise, and top-level await fails. (Phase 1a commit)
- **Scripts can't import a package that only `apps/web` depends on** (Node resolves from `scripts/`). Re-export what a check needs from the module under test, as `progress.ts` does with `Rating`. (pivot commit)
- **The pre-push hook checks that pnpm exists first.** Without that, a missing pnpm looks like a failed check. (Phase 0)
- **The one non-permissive production licence is `sharp`'s libvips (LGPL-3.0),** pulled in by Next for server-side image optimisation. It's dynamically linked and never reaches the browser, so it's acceptable. Re-check `pnpm licenses list --prod` when adding dependencies. (pivot commit)
- **`scripts/*.ts` have their own `tsconfig.json` and are part of `pnpm typecheck`.** Without it, editors type-checked them with no Node types (`node:fs`, `process`, `import.meta.dirname` showed as errors), and CI never looked at them, because tsx runs them without type-checking. (scripts-tsconfig commit)
