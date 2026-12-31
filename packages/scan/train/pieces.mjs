// The app's piece sets drawn at 128 pixels, as raw grey and alpha.
// pieces.mjs PIECES_DIR OUT.bin set ...
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const sharp = createRequire(import.meta.url)(process.env.SHARP ?? "sharp");
const [dir, out, ...sets] = process.argv.slice(2);
const all = [];
for (const s of sets)
    for (const p of ["wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP"]) {
        const { data, info } = await sharp(`${dir}/${s}/${p}.svg`, {
            density: 200,
            limitInputPixels: false,
        })
            .resize(128, 128, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .ensureAlpha()
            .toColourspace("srgb")
            .raw()
            .toBuffer({ resolveWithObject: true });
        const b = Buffer.alloc(128 * 128 * 2);
        for (let i = 0; i < 128 * 128; i++) {
            const o = i * info.channels;
            b[2 * i] = Math.round(0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]);
            b[2 * i + 1] = data[o + 3];
        }
        all.push(b);
    }
writeFileSync(out, Buffer.concat(all));
console.log(all.length);
