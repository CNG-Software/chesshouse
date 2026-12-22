// The iOS app's launch splash: an inline script the root layout runs in <head>, before first
// paint, that sets <html data-splash> so the `.app-splash` block in app/globals.css draws the
// king, lifts it and fades into the app (CSS only; it hides itself when done).
//
// - Only inside the app: Capacitor injects window.Capacitor at document start, so it exists
//   before inline head scripts run. In a browser it is absent and nothing happens.
// - Only on a cold start: a cold start opens a new web view with empty sessionStorage, so the
//   key set here keeps in-app navigations and reloads from replaying it.
// - Never with reduced motion (globals.css also hides it then, as a backstop).
// - It takes data-splash off again after SPLASH_MS.
//
// No React and no client imports, so the server layout can import it. This file and
// lib/native.ts are the only web modules that know about the native shell.

const SPLASH_KEY = "chesshouse.splash";

// The splash's length in app/globals.css (950ms delay + 250ms fade) plus a margin. After it
// the attribute comes off, so nothing can restart the animation later (reduced motion turned
// off mid-session, the body re-created) and lib/native.ts knows the splash is gone.
export const SPLASH_MS = 1300;

export const SPLASH_SCRIPT = `(function(){try{var c=window.Capacitor;if(c&&c.isNativePlatform&&c.isNativePlatform()&&!sessionStorage.getItem(${JSON.stringify(
    SPLASH_KEY,
)})&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){document.documentElement.setAttribute("data-splash","");sessionStorage.setItem(${JSON.stringify(
    SPLASH_KEY,
)},"1");setTimeout(function(){document.documentElement.removeAttribute("data-splash");},${SPLASH_MS});}}catch(e){}})();`;
