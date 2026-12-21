# Chesshouse for iPhone

A Capacitor shell that opens the live site, https://chesshouse.cngsoftware.com, full screen. It
runs on your own iPhone from Xcode with a free Apple ID. It isn't on the App Store.

## What it is

- The app loads the live site, so every deploy updates the app. There's nothing to rebuild for a
  web change.
- `www/index.html` is the only page inside the app. It shows when the site can't be reached.
- Run `pnpm --filter @chesshouse/ios sync` after changing `capacitor.config.ts`, adding a plugin
  or updating the Capacitor packages. It rewrites the generated files under `ios/`.
- Turbo and CI skip this package: it has no build, typecheck or lint script.

## One-time setup

You need Node 24 or later (Capacitor's command line tool requires it).

1. Point the command line tools at Xcode and accept its licence:

    ```sh
    sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
    sudo xcodebuild -license accept
    ```

2. In Xcode, open Settings, then Accounts, and add your Apple ID. A free account gets a Personal
   Team.
3. Connect the iPhone to the Mac by cable, unlock it and tap Trust.
4. On the iPhone, open Settings, then Privacy & Security, and turn on Developer Mode. The phone
   restarts. If the switch isn't there, keep the phone connected, open Xcode once, then look
   again.

## Run it on your iPhone

1. From the repo root, run `pnpm install`, then `pnpm --filter @chesshouse/ios sync`, then
   `pnpm --filter @chesshouse/ios open`. Xcode opens the project. The sync step writes files the
   project needs that aren't in git (the app's settings and the can't-connect page) and links the
   plugins, so run it again after every `pnpm install`.
2. Select the App project in the sidebar, then the App target, then Signing & Capabilities.
   Leave "Automatically manage signing" on and set Team to your Personal Team.
   Xcode writes your team ID into `project.pbxproj`; don't commit that change.
3. If Xcode says the bundle identifier isn't available, change `com.cngsoftware.chesshouse` to
   something only you would use, such as `com.yourname.chesshouse`. The change only affects your
   local build. Don't commit it unless you mean to.
4. Pick your iPhone in the device menu at the top of the window and press Run.
5. The first launch is refused until you trust yourself as a developer. On the iPhone, open
   Settings, then General, then VPN & Device Management, choose your Apple ID and tap Trust.
   Then open the app again.

A build signed with a free Apple ID expires after 7 days. When the app stops opening, connect the
phone and press Run in Xcode again. Your progress stays on the phone.

## Known limits

- Sign-in links from the email open in Safari, not in the app, so signing in from the app doesn't
  finish there. Opening links in the app needs a paid developer account (associated domains).
- The app keeps its own progress, separate from Safari's, and can't sync it with your account
  until sign-in works in the app.
- Links to other sites open in Safari.
