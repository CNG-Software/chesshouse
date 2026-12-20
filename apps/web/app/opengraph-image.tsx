// The site's share card: the landing page and every page without a card of its own.
import { siteCard } from "@/lib/og-card";
import { OG_CONTENT_TYPE, OG_SIZE, ogAlt } from "@/lib/share";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = ogAlt.site;

export default function Image() {
    return siteCard();
}
