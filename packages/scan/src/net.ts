// The small network that names a square's piece, run in plain code: no runtime to download, and
// the same arithmetic in Swift (Scan/TileNet.swift).
//
// It takes a 32x32 grey tile (0..1) and gives 13 likelihoods in the order of LABELS. Layers:
// three 3x3 convolutions (32, 64, 64 channels; zero padding, ReLU, 2x2 max pooling), a dense layer
// of 256 (ReLU) and one of 13 (softmax). The weights began as fenshot's (MIT, model/LICENSE) and
// were trained further on old books (train/README.md). They're 16-bit floats, a network's layers in
// the order of SIZES; a file may hold several networks, whose answers are averaged.

export const LABELS = "1KQRBNPkqrbnp"; // "1" is an empty square
export const CLASSES = 13;
export const TILE = 32;

type Net = Float32Array[]; // ten arrays, in the order of SIZES
export type Model = Net[];

// Weights then biases: conv1, conv2, conv3, dense1, dense2.
const SIZES = [
    32 * 9,
    32,
    64 * 32 * 9,
    64,
    64 * 64 * 9,
    64,
    256 * 1024,
    256,
    CLASSES * 256,
    CLASSES,
];

function fromHalf(h: number): number {
    const sign = h & 0x8000 ? -1 : 1;
    const exp = (h >> 10) & 31;
    const frac = h & 1023;
    return exp === 0 ? sign * frac * 2 ** -24 : sign * (1 + frac / 1024) * 2 ** (exp - 15);
}

export function parseModel(file: ArrayBuffer): Model {
    const one = SIZES.reduce((a, b) => a + b, 0) * 2;
    if (!file.byteLength || file.byteLength % one) throw new Error("not a tile model");
    const view = new DataView(file);
    const nets: Model = [];
    for (let at = 0; at < file.byteLength;) {
        nets.push(
            SIZES.map((n) => {
                const out = new Float32Array(n);
                for (let i = 0; i < n; i++, at += 2) out[i] = fromHalf(view.getUint16(at, true));
                return out;
            }),
        );
    }
    return nets;
}

// A convolution with its ReLU and pooling: `from` channels of n x n in, `to` of n/2 x n/2 out.
function layer(
    input: Float32Array,
    from: number,
    n: number,
    weights: Float32Array,
    bias: Float32Array,
    to: number,
): Float32Array {
    const half = n / 2;
    const s = n + 2; // a border of zeros, so the inner loop needs no edge test
    const pad = new Float32Array(from * s * s);
    for (let c = 0; c < from; c++) {
        for (let y = 0; y < n; y++) {
            const row = (c * n + y) * n;
            pad.set(input.subarray(row, row + n), (c * s + y + 1) * s + 1);
        }
    }
    const out = new Float32Array(to * half * half);
    const sum = new Float32Array(n * n);
    for (let o = 0; o < to; o++) {
        sum.fill(bias[o]!);
        for (let c = 0; c < from; c++) {
            const k = (o * from + c) * 9;
            const k0 = weights[k]!;
            const k1 = weights[k + 1]!;
            const k2 = weights[k + 2]!;
            const k3 = weights[k + 3]!;
            const k4 = weights[k + 4]!;
            const k5 = weights[k + 5]!;
            const k6 = weights[k + 6]!;
            const k7 = weights[k + 7]!;
            const k8 = weights[k + 8]!;
            for (let y = 0; y < n; y++) {
                let a = (c * s + y) * s;
                let b = a + s;
                let d = b + s;
                let i = y * n;
                for (let x = 0; x < n; x++, a++, b++, d++, i++) {
                    sum[i]! +=
                        k0 * pad[a]! +
                        k1 * pad[a + 1]! +
                        k2 * pad[a + 2]! +
                        k3 * pad[b]! +
                        k4 * pad[b + 1]! +
                        k5 * pad[b + 2]! +
                        k6 * pad[d]! +
                        k7 * pad[d + 1]! +
                        k8 * pad[d + 2]!;
                }
            }
        }
        for (let y = 0; y < half; y++) {
            for (let x = 0; x < half; x++) {
                const i = 2 * (y * n + x);
                out[(o * half + y) * half + x] = Math.max(
                    0,
                    sum[i]!,
                    sum[i + 1]!,
                    sum[i + n]!,
                    sum[i + n + 1]!,
                );
            }
        }
    }
    return out;
}

function dense(x: Float32Array, weights: Float32Array, bias: Float32Array): Float32Array {
    const out = new Float32Array(bias.length);
    for (let o = 0; o < out.length; o++) {
        let sum = bias[o]!;
        const row = o * x.length;
        for (let i = 0; i < x.length; i++) sum += weights[row + i]! * x[i]!;
        out[o] = sum;
    }
    return out;
}

function runTile(net: Net, tile: Float32Array): Float32Array {
    const a = layer(tile, 1, 32, net[0]!, net[1]!, 32);
    const b = layer(a, 32, 16, net[2]!, net[3]!, 64);
    const c = layer(b, 64, 8, net[4]!, net[5]!, 64);
    const hidden = dense(c, net[6]!, net[7]!).map((v) => Math.max(0, v));
    const scores = dense(hidden, net[8]!, net[9]!);
    const top = Math.max(...scores);
    const exp = scores.map((v) => Math.exp(v - top));
    const total = exp.reduce((x, y) => x + y, 0);
    return exp.map((v) => v / total);
}

const ALL = Array.from({ length: 64 }, (_, s) => s);

// The likelihoods of a flattened board's 64 squares (a8 first, 13 each), the networks' averaged.
// `board` is 256x256, 0..255. Only `squares` are read; the others stay 0.
export function classify(model: Model, board: Float32Array, squares = ALL): Float32Array {
    const out = new Float32Array(64 * CLASSES);
    const tile = new Float32Array(TILE * TILE);
    for (const s of squares) {
        const top = (s >> 3) * TILE;
        const left = (s % 8) * TILE;
        for (let y = 0; y < TILE; y++) {
            for (let x = 0; x < TILE; x++) {
                tile[y * TILE + x] = board[(top + y) * 8 * TILE + left + x]! / 255;
            }
        }
        for (const net of model) {
            const p = runTile(net, tile);
            for (let c = 0; c < CLASSES; c++) out[s * CLASSES + c]! += p[c]! / model.length;
        }
    }
    return out;
}
