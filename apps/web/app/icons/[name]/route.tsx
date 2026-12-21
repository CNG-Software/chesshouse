// The manifest's icons (app/manifest.ts): /icons/192, /icons/512 and /icons/maskable-512, plus
// /icons/1024 for the iOS app (apps/ios). Rendered once at build time (lib/app-icon.tsx).
import { appIcon } from "@/lib/app-icon";

const ICONS = {
    "192": { size: 192, king: 0.62 },
    "512": { size: 512, king: 0.62 },
    // A maskable icon may be cropped to a circle 80% wide; the king's corners stay at about
    // 31% of the width from the centre, inside that safe zone.
    "maskable-512": { size: 512, king: 0.56 },
    // The iOS app icon (apps/ios AppIcon set), full bleed; iOS rounds the corners itself.
    "1024": { size: 1024, king: 0.62 },
} as const;

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
    return Object.keys(ICONS).map((name) => ({ name }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
    const { name } = await params;
    const icon = ICONS[name as keyof typeof ICONS];
    if (!icon) return new Response(null, { status: 404 });
    return appIcon(icon);
}
