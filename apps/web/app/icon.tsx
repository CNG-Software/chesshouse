// The favicon: the wordmark's tile, a brass king on charcoal (lib/app-icon.tsx).
import { appIcon } from "@/lib/app-icon";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
    return appIcon({ size: 32, king: 0.72, tile: true });
}
