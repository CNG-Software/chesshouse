// Chesshouse service worker: plain JS, no dependencies, no build step. Registered by
// lib/pwa.ts (production only). Every page is statically generated, so the strategy is simple:
//
// - Navigations: network first, keyed by path (query dropped). With a cached copy, a network
//   answer slower than 4s or a 5xx serves the copy instead (the network still updates it).
//   Offline with no copy: /offline. Every page visited online is saved, with its assets and,
//   for /openings/<slug>/..., that opening's lessons JSON (Review needs every due opening's).
// - /_next/static/* and /icon?<hash>, /apple-icon?<hash>: cache first (hashed).
// - /manifest.webmanifest, /icons/*, /pieces/*, /data/openings/*: stale-while-revalidate.
// - /data/scan/<version>.bin, the diagram reader's weights: cache first (the version names the
//   file). Saved the first time a scan asks for them, never at install, in a cache of their own
//   that the sweep and a new VERSION leave alone, which holds the last two versions.
// - RSC requests (client-side navigation payloads): network only. Offline they fail with a
//   network error, Next falls back to a full navigation, and that is served from the cache.
// - Never touched: other methods, other origins (Supabase), /auth/* (the old sign-in callback)
//   and /sign-in.
//
// Saving a page saves the assets its HTML references and, recursively, the chunks those
// chunks load lazily (the board, the openings catalog). Install saves the core pages. The
// "cache-openings" message (lib/pwa.ts, type SwMessage) saves each starred opening's page and
// all of its lines' learn and drill pages, re-saving any page from an older build. Afterwards,
// and on activate, a sweep deletes hashed assets no saved page needs any more.
//
// Bump VERSION whenever this file's logic changes: activate then deletes the old caches
// (all but the diagram reader's).
const VERSION = "v4";
const PAGES = `ch-pages-${VERSION}`;
const STATIC = `ch-static-${VERSION}`;
const DATA = `ch-data-${VERSION}`;
const SCAN_VERSIONS = 2;
const SCAN = "ch-scan"; // no VERSION: the weights are large and their URLs carry their own
const STATIC_BACKSTOP = 1500; // the sweep keeps the cache tight; this only guards runaway growth
const MAX_IN_FLIGHT = 4;
const MAX_SLUGS = 50;
const NAV_TIMEOUT_MS = 4000;
const BUILD_HEADER = "X-Chesshouse-Build";
const CORE = ["/", "/openings", "/review", "/review/repertoire", "/analysis", "/offline"];
const ORIGIN = self.location.origin;
const MATCH = { ignoreVary: true }; // Next sends Vary: RSC, ...; keys here are plain URLs

let latestBuild = null; // the newest build id seen in a page fetched from the network
let dirty = false; // a page was saved since the last sweep

// ---------- lifecycle ----------

self.addEventListener("install", (event) => {
    event.waitUntil(
        // One failed URL must not fail the install: the worker still serves what it has.
        Promise.allSettled(CORE.map((path) => savePage(path, { refresh: true }))).then(() =>
            self.skipWaiting(),
        ),
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        (async () => {
            const keep = new Set([PAGES, STATIC, DATA, SCAN]);
            const names = await caches.keys();
            await Promise.all(
                names
                    .filter((n) => n.startsWith("ch-") && !keep.has(n))
                    .map((n) => caches.delete(n)),
            );
            await self.clients.claim();
            await sweep().catch(() => {});
        })(),
    );
});

// ---------- routing ----------

function isSkipped(path) {
    return (
        path === "/sw.js" ||
        path === "/auth" ||
        path.startsWith("/auth/") ||
        path === "/sign-in" ||
        path.startsWith("/sign-in/")
    );
}

function isRsc(request, url) {
    return (
        request.headers.get("RSC") === "1" ||
        url.searchParams.has("_rsc") ||
        url.pathname.endsWith(".rsc")
    );
}

// Content-hashed: the URL changes whenever the file does.
function isHashed(url) {
    return (
        url.pathname.startsWith("/_next/static/") ||
        ((url.pathname === "/icon" || url.pathname === "/apple-icon") && url.search !== "")
    );
}

// A cached asset's name: its URL without the #fragment. The diagram reader's worker is opened as
// turbopack-worker-<hash>.js#params=..., and must be the file that saving a page saves.
function assetKey(href) {
    const url = new URL(href, ORIGIN);
    url.hash = "";
    return url.href;
}

// A worker's script takes its address from the response, and a cached response's address has no
// #fragment, where Turbopack puts what the worker needs to start ("Missing worker bootstrap
// config"). A response made here has no address, so the browser uses the one it asked for.
function nameless(response) {
    if (response.type === "error") return response;
    const { status, statusText, headers } = response;
    return new Response(response.body, { status, statusText, headers });
}

// Same URL across deploys.
function isUnhashed(url) {
    const p = url.pathname;
    return (
        p === "/manifest.webmanifest" ||
        p.startsWith("/icons/") ||
        p.startsWith("/pieces/") ||
        p === "/icon" ||
        p === "/apple-icon"
    );
}

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== ORIGIN || isSkipped(url.pathname)) return;

    if (isRsc(request, url)) {
        event.respondWith(fetch(request).catch(() => Response.error()));
    } else if (request.mode === "navigate") {
        event.respondWith(navigate(event, url));
    } else if (isHashed(url)) {
        const response = cacheFirst(event);
        event.respondWith(request.destination === "worker" ? response.then(nameless) : response);
    } else if (isUnhashed(url)) {
        event.respondWith(staleWhileRevalidate(event, STATIC, url.href));
    } else if (url.pathname.startsWith("/data/openings/")) {
        event.respondWith(staleWhileRevalidate(event, DATA, url.pathname));
    } else if (url.pathname.startsWith("/data/scan/")) {
        event.respondWith(scanWeights(event, url.pathname));
    }
    // Anything else goes to the network untouched.
});

// ---------- cache helpers (a cache error never breaks a response) ----------

// Pages are keyed by path alone, so /openings?mine=1 offline falls back to /openings.
function pageKey(path) {
    return new URL(path, ORIGIN).pathname;
}

// A redirected response can't answer a navigation later (its redirect mode is "manual").
function cacheable(response) {
    return response.ok && response.type === "basic" && !response.redirected;
}

async function match(cacheName, key) {
    try {
        return await (await caches.open(cacheName)).match(key, MATCH);
    } catch {
        return undefined;
    }
}

async function put(cacheName, key, response) {
    try {
        await (await caches.open(cacheName)).put(key, response);
        if (cacheName === STATIC) trimStatic();
        return true;
    } catch {
        return false; // quota exceeded or similar: serve the response anyway
    }
}

// ---------- strategies ----------

async function navigate(event, url) {
    const key = pageKey(url.pathname);
    // Registered synchronously: saving may finish after the cached copy has been served.
    let saved;
    event.waitUntil(new Promise((resolve) => (saved = resolve)));
    const network = fetch(event.request).then(
        (response) => {
            if (cacheable(response)) {
                storePage(key, response.clone())
                    .catch(() => {})
                    .finally(saved);
            } else saved();
            return response;
        },
        (error) => {
            saved();
            throw error;
        },
    );

    const cached = await match(PAGES, key);
    if (!cached) {
        try {
            return await network;
        } catch {
            return (await match(PAGES, "/offline")) || Response.error();
        }
    }
    const slow = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS, null));
    try {
        const response = await Promise.race([network, slow]);
        if (response && response.status < 500) return response;
    } catch {
        // offline: the cached copy below
    }
    return cached;
}

async function cacheFirst(event) {
    const key = assetKey(event.request.url);
    const hit = await match(STATIC, key);
    if (hit) return hit;
    let response;
    try {
        response = await fetch(event.request);
    } catch {
        return Response.error();
    }
    if (cacheable(response)) event.waitUntil(put(STATIC, key, response.clone()));
    return response;
}

async function staleWhileRevalidate(event, cacheName, key) {
    const hit = await match(cacheName, key);
    const network = fetch(event.request).then(async (response) => {
        if (cacheable(response)) await put(cacheName, key, response.clone());
        return response;
    });
    if (hit) {
        event.waitUntil(network.catch(() => {}));
        return hit;
    }
    return network.catch(() => Response.error());
}

// Cache first. The version before stays too: a page saved before the last deploy still asks for it.
async function scanWeights(event, key) {
    const hit = await match(SCAN, key);
    if (hit) return hit;
    let response;
    try {
        response = await fetch(event.request);
    } catch {
        return Response.error();
    }
    if (cacheable(response)) event.waitUntil(saveScanWeights(key, response.clone()));
    return response;
}

async function saveScanWeights(key, response) {
    if (!(await put(SCAN, key, response))) return;
    const cache = await caches.open(SCAN);
    const saved = await cache.keys(); // oldest first
    for (const request of saved.slice(0, -SCAN_VERSIONS)) await cache.delete(request);
}

// Oldest first past the backstop. Cache keys come back in insertion order.
let trimming = null;
function trimStatic() {
    trimming ??= (async () => {
        const cache = await caches.open(STATIC);
        const keys = await cache.keys();
        const extra = keys.length - STATIC_BACKSTOP;
        for (let i = 0; i < extra; i++) await cache.delete(keys[i]);
    })()
        .catch(() => {})
        .finally(() => (trimming = null));
    return trimming;
}

// ---------- background saving ----------

// At most MAX_IN_FLIGHT fetches at a time across install and every cache-openings run.
let active = 0;
const queue = [];
function limitedFetch(url) {
    return new Promise((resolve, reject) => {
        queue.push({ url, resolve, reject });
        pump();
    });
}
function pump() {
    while (active < MAX_IN_FLIGHT && queue.length) {
        const job = queue.shift();
        active++;
        fetch(job.url, { credentials: "same-origin" })
            .then(job.resolve, job.reject)
            .finally(() => {
                active--;
                pump();
            });
    }
}

// The same URL asked for twice (overlapping runs, shared chunks) is fetched once.
const pending = new Map();
function once(key, task) {
    let p = pending.get(key);
    if (!p) {
        p = task().finally(() => pending.delete(key));
        pending.set(key, p);
    }
    return p;
}

// Next puts the build id in every page's inline RSC payload as "b":"<id>" (escaped in a string).
function buildIdOf(html) {
    const m = /\\?"b\\?":\\?"([\w-]+)/.exec(html);
    return m ? m[1] : null;
}

function assetUrls(candidates) {
    const urls = new Set();
    for (const raw of candidates) {
        let url;
        try {
            url = new URL(raw, ORIGIN);
        } catch {
            continue;
        }
        if (url.origin === ORIGIN && (isHashed(url) || isUnhashed(url)))
            urls.add(assetKey(url.href));
    }
    return [...urls];
}

// Same-origin assets a page's HTML references: <script src>, <link href> (stylesheets,
// preloaded fonts and chunks, icons, manifest), and chunk paths inside the inline RSC payload.
function assetsIn(html) {
    const found = [];
    const tag = /<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]+)"/gi;
    for (const m of html.matchAll(tag)) found.push(m[1].replace(/&amp;/g, "&"));
    const chunk = /(?:\/_next\/)?static\/(?:chunks|css|media)\/[\w\-.~%@/]+/g;
    for (const m of html.matchAll(chunk)) {
        found.push(m[0].startsWith("/_next/") ? m[0] : `/_next/${m[0]}`);
    }
    return assetUrls(found);
}

// What a chunk loads lazily ("static/chunks/<name>.js" strings), or the fonts a stylesheet
// points at. Piece-set SVGs in CSS are left out: a board saves the set it shows.
function refsIn(text, href) {
    const found = [];
    if (new URL(href).pathname.endsWith(".css")) {
        for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
            if (m[1].startsWith("data:")) continue;
            const url = new URL(m[1], href);
            if (url.pathname.startsWith("/_next/static/media/")) found.push(url.href);
        }
    } else {
        const chunk = /static\/(?:chunks\/[\w\-.~%@]+\.(?:js|css)|media\/[\w\-.~%@]+)/g;
        for (const m of text.matchAll(chunk)) found.push(`/_next/${m[0]}`);
    }
    return assetUrls(found);
}

// References of a saved JS or CSS asset, read once per worker lifetime.
const refsByUrl = new Map();
async function refsOf(href, response) {
    if (!/\.(?:js|css)$/.test(new URL(href).pathname)) return [];
    let refs = refsByUrl.get(href);
    if (!refs) {
        const r = response || (await match(STATIC, href));
        if (!r) return [];
        refs = refsIn(await r.text(), href);
        refsByUrl.set(href, refs);
    }
    return refs;
}

// Saves one asset unless cached, and returns what it references. Never waits on another
// asset, so chunks that reference each other can't deadlock.
function saveAsset(href) {
    return once(href, async () => {
        let response = await match(STATIC, href);
        if (!response) {
            const fresh = await limitedFetch(href);
            if (!cacheable(fresh)) return [];
            response = fresh.clone();
            await put(STATIC, href, fresh);
        }
        return refsOf(href, response);
    });
}

// Saves assets and everything they reference, breadth first.
async function saveAssets(hrefs) {
    const seen = new Set();
    let frontier = hrefs;
    while (frontier.length) {
        const fresh = frontier.filter((h) => !seen.has(h));
        for (const h of fresh) seen.add(h);
        const results = await Promise.allSettled(fresh.map(saveAsset));
        frontier = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    }
}

// Stores a page fetched from the network (its build id in a header, so staleness checks
// never re-read the HTML), then its assets and, for an opening's pages, its lessons JSON.
async function storePage(key, response) {
    const html = await response.text();
    const build = buildIdOf(html);
    if (build) latestBuild = build;
    const headers = new Headers(response.headers);
    headers.delete("Content-Encoding"); // the body is already decoded
    headers.delete("Content-Length");
    if (build) headers.set(BUILD_HEADER, build);
    const copy = new Response(html, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
    if (await put(PAGES, key, copy)) dirty = true;
    const slug = /^\/openings\/([a-z0-9-]+)/.exec(key)?.[1];
    await Promise.allSettled([saveAssets(assetsIn(html)), slug ? saveOpeningData(slug) : null]);
}

// Saves a page unless a copy from the newest known build is already cached.
function savePage(path, { refresh = false } = {}) {
    const key = pageKey(path);
    return once(`page:${key}`, async () => {
        if (!refresh) {
            const cached = await match(PAGES, key);
            const build = cached?.headers.get(BUILD_HEADER);
            if (cached && !(latestBuild && build && build !== latestBuild)) return;
        }
        const response = await limitedFetch(key);
        if (cacheable(response)) await storePage(key, response);
    });
}

function dataPath(slug) {
    return `/data/openings/${encodeURIComponent(slug)}`;
}

// Saves an opening's lessons JSON if it isn't cached (navigations; Review needs it offline).
function saveOpeningData(slug) {
    const path = dataPath(slug);
    return once(`data:${path}`, async () => {
        if (await match(DATA, path)) return;
        const response = await limitedFetch(path);
        if (cacheable(response)) await put(DATA, path, response);
    });
}

// An opening's lessons JSON: fresh from the network, else the cached copy.
async function openingData(slug) {
    const path = dataPath(slug);
    try {
        const response = await limitedFetch(path);
        if (cacheable(response)) {
            await put(DATA, path, response.clone());
            return await response.json();
        }
    } catch {
        // offline: fall through to the cached copy
    }
    const hit = await match(DATA, path);
    return hit ? hit.json() : null;
}

async function cacheOpening(slug) {
    const data = await openingData(slug);
    if (!data || !Array.isArray(data.lines)) return;
    const base = `/openings/${encodeURIComponent(slug)}`;
    // Fetched fresh first when no build id is known yet, so older line pages can be spotted.
    await savePage(base, { refresh: latestBuild === null });
    const paths = [];
    for (const line of data.lines) {
        if (!line || typeof line.id !== "string") continue;
        const id = encodeURIComponent(line.id);
        paths.push(`${base}/${id}/learn`, `${base}/${id}/drill`);
    }
    await Promise.allSettled(paths.map((p) => savePage(p)));
}

// Mark and sweep: every hashed asset reachable from a saved page stays, the rest goes.
// Unhashed files (pieces, icons, manifest) are few and always kept.
async function sweep() {
    dirty = false;
    await Promise.allSettled([...pending.values()]); // let in-flight saves land first
    const pages = await caches.open(PAGES);
    const live = new Set();
    let frontier = [];
    for (const request of await pages.keys()) {
        const page = await pages.match(request, MATCH);
        if (page) frontier.push(...assetsIn(await page.text()));
    }
    while (frontier.length) {
        const fresh = frontier.filter((h) => !live.has(h));
        for (const h of fresh) live.add(h);
        frontier = (await Promise.all(fresh.map((h) => refsOf(h)))).flat();
    }
    const statics = await caches.open(STATIC);
    for (const request of await statics.keys()) {
        if (isHashed(new URL(request.url)) && !live.has(assetKey(request.url))) {
            await statics.delete(request);
            refsByUrl.delete(assetKey(request.url));
        }
    }
    await trimStatic();
}

self.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.type !== "cache-openings" || !Array.isArray(data.slugs)) return;
    const slugs = data.slugs
        .filter((s) => typeof s === "string" && /^[a-z0-9-]+$/.test(s))
        .slice(0, MAX_SLUGS);
    event.waitUntil(
        Promise.allSettled(slugs.map(cacheOpening))
            .then(() => (dirty ? sweep() : undefined))
            .catch(() => {}),
    );
});
