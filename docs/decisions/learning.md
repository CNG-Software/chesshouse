# Learning: guided mode, drills, spaced repetition

Scope: `apps/web/components/lesson/**`, `apps/web/components/review/**`, `apps/web/lib/progress.ts`, `scripts/check-progress.ts`.

- **One FSRS card per line (`ts-fsrs`, MIT), not one per move.** A line is what a player remembers as a unit, and it keeps the review queue short. (pivot commit)
- **Grading comes from the drill, not a self-rating button.** No mistakes is Good, one mistake is Hard, and two or more, or a revealed move, is Again. Learners are bad at grading themselves; the board already knows. (pivot commit)
- **FSRS keeps a new line in short learning steps first** (minutes), then spaces it out by days. So a line drilled for the first time comes back the same day. That's intended. (pivot commit)
- **Only a legal but wrong move counts as a mistake.** An illegal drop just snaps back. The second wrong try on the same move draws the answer as an arrow, and that counts as revealed. (pivot commit)
- **Finishing the guided walkthrough marks a line "learned"** but doesn't schedule it. Only a drill creates the card. (pivot commit)
- **The review queue is frozen when `/review` opens**, so finishing a line (which reschedules it) doesn't reshuffle what's left. (pivot commit)
- **`lib/progress.ts` is the only reader and writer of progress.** Its pure functions (`withDrill`, `statusOf`, `dueKeys`, `parse`) are tested by `check-progress` with a fake clock. The storage sits behind a tiny `Store` interface so Supabase can replace localStorage later. Unreadable or unknown-version data starts fresh instead of crashing. (pivot commit)
- **Times render only after mount (`useNow`)** so server HTML and the first client render match. Due labels fill in after hydration. (pivot commit)
- **Learn has narration** (Play/Pause, Space): it advances every 3.2s and stops at the end. Any manual step pauses it. (experience commit)
- **A wrong drill move gets a thud, a short shake of the explanation and a 30ms vibration on phones**, so the error is felt without a dialog. A perfect drill flashes the board frame once. (experience commit)
- **`lastOpened` in progress** records the last opening learned or drilled, for "Continue" on the landing page. A malformed value is dropped (`check-progress`). (experience commit)
