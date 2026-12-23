# Chesshouse for iPhone

The native SwiftUI app: Openings, Learn, Drill, Review and Settings, with every lesson bundled, so
it works fully offline. It needs iOS 26 or later. It runs on your own iPhone from Xcode with a free
Apple ID; it isn't on the App Store.

The lessons, legal moves, colours, boards and piece sets come from the website's sources. Generate
them before the first build and after any content, theme or piece change:

```sh
pnpm install
pnpm --filter @chesshouse/ios generate
```

The Xcode build stops with that command if the generated files are missing. Accounts switch on
when `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are set in the
environment or in `apps/web/.env.local`; without them the app is guest-only.

## One-time setup

1. Point the command line tools at Xcode and accept its licence:

    ```sh
    sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
    sudo xcodebuild -license accept
    ```

2. In Xcode, open Settings, then Accounts, and add your Apple ID. A free account gets a Personal
   Team.
3. Connect the iPhone by cable, unlock it and tap Trust.
4. On the iPhone, open Settings, then Privacy & Security, and turn on Developer Mode. The phone
   restarts.

## Run it on your iPhone

1. Open `apps/ios/Chesshouse.xcodeproj`.
2. Select the Chesshouse target, then Signing & Capabilities. Leave "Automatically manage signing"
   on and set Team to your Personal Team. Xcode writes your team ID into `project.pbxproj`; don't
   commit that change.
3. If the bundle identifier isn't available, change `com.cngsoftware.chesshouse` to something only
   you would use, locally.
4. Pick your iPhone in the device menu and press Run.
5. The first launch is refused until you trust yourself as a developer: on the iPhone, open
   Settings, then General, then VPN & Device Management, choose your Apple ID and tap Trust.

A build signed with a free Apple ID expires after 7 days; press Run again. Progress stays on the
phone, and in your account if you're signed in.

## Signing in

Settings, then Account: enter your email, then the code from the email. For the code to appear,
the Supabase "Magic Link" and "Confirm signup" email templates must include `{{ .Token }}`, and
the project's Email OTP Length must be 6 (the website uses the same code). Your progress merges
with the website's, line by line.

## Tests

- **Unit tests (`ChesshouseTests`)**: they replay `fixtures/progress-vectors.json` (the website's
  learning rules) and cover content, storage, sync with a fake transport, and reminders. They run
  as a Swift package, on a Mac or on Linux, and CI runs them on every push:

    ```sh
    pnpm --filter @chesshouse/ios generate
    swift test --package-path apps/ios
    ```

- **UI tests (`ChesshouseUITests`)**: the board (tap, drag, illegal move, promotion), the core
  flow (learn the Italian, drill it perfectly, find it due 30 days later), the appearance switch
  and hidden scroll indicators. They need the iPhone simulator, so CI doesn't run them: use ⌘U
  in Xcode, or:

    ```sh
    xcodebuild -project apps/ios/Chesshouse.xcodeproj -scheme Chesshouse \
        -destination 'platform=iOS Simulator,name=iPhone 18 Pro' test
    ```

The contract the code follows is [CONTRACT.md](CONTRACT.md).
