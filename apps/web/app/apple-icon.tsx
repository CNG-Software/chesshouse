// The iPhone home screen icon. Full bleed: iOS rounds the corners itself (lib/app-icon.tsx).
import { appIcon } from "@/lib/app-icon";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
    return appIcon({ size: 180, king: 0.62 });
}
