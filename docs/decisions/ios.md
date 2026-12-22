# iOS app

Scope: `apps/ios/**`, `scripts/export-ios.ts`, `scripts/gen-progress-vectors.ts`, `fixtures/progress-vectors.json`.

- **Native SwiftUI, a second codebase, replacing the Capacitor shell** (owner's choice). A shell couldn't sign in (the email link opens Safari) and Apple rejects thin web wrappers (guideline 4.2). iOS 26+ only, so Liquid Glass comes from the system with no fallbacks. Explore and the repertoire drill wait for v1.1. (native-ios commit)
- **What's shared is generated, never retyped.** `export-ios.ts` writes the lessons, the theme (from `globals.css` through check-themes' own parser, `scripts/lib/theme-css.ts`), the piece sets and the Supabase config. All of it is git-ignored, and a build phase fails with the command to run if any is missing. (native-ios commit)
- **No chess rules in Swift.** The content build stores every legal learner move (`legal`, UCI) from `chess.ts`, so a drill only checks membership. That keeps non-negotiable 6 and avoids a chess library; Explore needs move generation and gets its own decision. (native-ios commit)
- **`progress.ts` is the reference for learning rules; Swift must reproduce its vectors.** `gen-progress-vectors.ts` records the outputs of `progress.ts` on a fake clock: grading, sequences, merges, parsing and rows. `check-progress` fails if the file is stale, and the Swift tests replay every case. Stability and difficulty must match within 1e-6; everything else exactly. (native-ios commit)
- **swift-fsrs 6.0.0 rounds the Hard learning step to whole minutes; ts-fsrs doesn't** (5.5 min vs 6). `ProgressRules.withTsFsrsHardStep` recomputes that due date the ts-fsrs way. Drop it if swift-fsrs fixes it upstream. 5,600 random drills matched ts-fsrs. (native-ios commit)
- **Sign-in is an emailed code (`verifyOTP`), not a link**, so it works with a free Apple ID (no universal links). The Supabase "Magic Link" and "Confirm signup" templates must include `{{ .Token }}` next to the link. (native-ios commit)
- **On sign-in, local changes wait for the first pull and merge** before they push. Otherwise a change could overwrite a newer account row before the merge sees it. The website pushes immediately; this is stricter on purpose. (native-ios commit)
- **The script is `generate`, not `prepare`**: pnpm runs a workspace package's `prepare` on every install. (native-ios commit)
- **Agents running iOS tests in parallel each need their own simulator** (`xcrun simctl create`): UI tests relaunch the app and kill another agent's unit-test host mid-run, which looks like a random hang. (native-ios commit)
