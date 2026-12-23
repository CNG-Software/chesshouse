// Gate for the product version (docs/decisions/infra-tooling.md): the root VERSION file is the
// one version of the website and the iPhone app, in the v1.xx form (owner's rule), and Xcode's
// MARKETING_VERSION in every build configuration equals it, so Settings on the phone and the
// website's Board and theme dialog show the same number. It then breaks copies on purpose and
// confirms each breakage is caught.
import { readFileSync } from "node:fs";

const VERSION_FILE = "VERSION";
const PBXPROJ = "apps/ios/Chesshouse.xcodeproj/project.pbxproj";

let failed = false;
function say(ok: boolean, msg: string) {
    if (!ok) failed = true;
    console.log(`${ok ? "  ok  " : "  FAIL"} ${msg}`);
}

// The problems with a VERSION text and a project file, or [] when they agree.
function problems(versionText: string, pbxproj: string): string[] {
    const out: string[] = [];
    const version = versionText.trim();
    if (!/^1\.\d{2}$/.test(version)) {
        out.push(`VERSION is "${version}", not 1.xx (two digits, no "v")`);
    }
    const marketing = [...pbxproj.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((m) => m[1]!);
    if (marketing.length === 0) out.push("no MARKETING_VERSION in the Xcode project");
    for (const m of marketing) {
        if (m.trim() !== version)
            out.push(`Xcode MARKETING_VERSION is ${m}, VERSION is ${version}`);
    }
    return out;
}

console.log("check-version");
const versionText = readFileSync(VERSION_FILE, "utf8");
const pbxproj = readFileSync(PBXPROJ, "utf8");
const found = problems(versionText, pbxproj);
for (const p of found) say(false, p);
say(found.length === 0, `VERSION ${versionText.trim()} matches Xcode's MARKETING_VERSION`);

// Break copies on purpose: each must be caught.
const version = versionText.trim();
const breaks: [string, string, string][] = [
    ["a one-digit minor (1.1)", "1.1", pbxproj.replaceAll(`= ${version};`, "= 1.1;")],
    ['a leading "v" (v1.01)', "v1.01", pbxproj],
    ["a major other than 1 (2.00)", "2.00", pbxproj.replaceAll(`= ${version};`, "= 2.00;")],
    [
        "Xcode left behind (one configuration)",
        version,
        pbxproj.replace(`MARKETING_VERSION = ${version};`, "MARKETING_VERSION = 1.0;"),
    ],
    ["no MARKETING_VERSION at all", version, pbxproj.replaceAll("MARKETING_VERSION", "X_VERSION")],
];
for (const [name, v, p] of breaks) say(problems(v, p).length > 0, `catches ${name}`);

console.log(failed ? "check-version: FAILED" : "check-version: ok");
process.exit(failed ? 1 : 0);
