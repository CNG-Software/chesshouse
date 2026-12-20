// Share metadata (Open Graph, canonical URL) for pages. The root layout sets the site-wide
// defaults; a page that sets `openGraph` replaces the layout's whole object (Next merges metadata
// shallowly, per top-level key), so every page goes through here to keep them.
//
// Images are always explicit. A page that sets `openGraph` without `images` loses the image it
// would inherit from a parent segment, and listing them here also lets each card carry its own
// alt text (an `opengraph-image` route's `alt` export can't vary with the params). The URLs are
// the colocated `opengraph-image` routes, which build the cards (lib/og-card.tsx).
import type { Metadata } from "next";
import type { Line, Opening } from "@chesshouse/openings";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";
// Appended to the card URLs: share sites cache images by URL, so bump it when the cards' look
// changes and old previews refresh.
export const OG_VERSION = "1";

// Alt text for each card.
export const ogAlt = {
    site: "Chesshouse: every opening move has a reason",
    opening: (o: Opening) => `${o.name}: its key position on a chessboard`,
    line: (o: Opening, l: Line) => `${o.name}, ${l.name}: the position at the end of the line`,
};

export const SITE_OPEN_GRAPH = {
    siteName: "Chesshouse",
    type: "website",
    locale: "en_GB",
} as const;

type Share = {
    title: string;
    description: string;
    // The page's own path, e.g. "/openings/italian".
    path: string;
    // The card: the path of an opengraph-image route ("/opengraph-image" is the site card).
    image: { path: string; alt: string };
};

export function shareMetadata({ title, description, path, image }: Share): Metadata {
    return {
        alternates: { canonical: path },
        openGraph: {
            ...SITE_OPEN_GRAPH,
            // The site name, as the page title template adds it.
            title: `${title} | Chesshouse`,
            description,
            url: path,
            images: [
                {
                    url: `${image.path}?v=${OG_VERSION}`,
                    alt: image.alt,
                    type: OG_CONTENT_TYPE,
                    ...OG_SIZE,
                },
            ],
        },
    };
}
