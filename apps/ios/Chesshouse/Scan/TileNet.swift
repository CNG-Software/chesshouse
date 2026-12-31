// The small networks that name a square's piece. The Swift twin of packages/scan/src/net.ts, the
// REFERENCE: the same layers and weights, held to the original networks' answers by
// fixtures/scan/network.json (TileNetTests).
//
// Each network takes a 32x32 grey tile (0..1) and gives 13 likelihoods in the order of `labels`.
// Layers: three 3x3 convolutions (32, 64, 64 channels; zero padding, ReLU, 2x2 max pooling), a
// dense layer of 256 (ReLU) and one of 13 (softmax). Here every layer is one matrix product over
// many tiles at once, which Accelerate does quickly even in a Debug build. Pure Foundation,
// Linux-safe.
import Foundation

struct TileModel: Sendable {
    static let labels = Array("1KQRBNPkqrbnp")  // "1" is an empty square
    static let classes = 13
    static let tile = 32

    // Weights then biases: conv1, conv2, conv3, dense1, dense2.
    private static let sizes = [
        32 * 9, 32, 64 * 32 * 9, 64, 64 * 64 * 9, 64, 256 * 1024, 256, classes * 256, classes,
    ]

    private let networks: [[[Float]]]

    // model/tiles.bin: 16-bit floats, each network's layers in the order of `sizes`.
    init?(data: Data) {
        let one = Self.sizes.reduce(0, +) * 2
        guard !data.isEmpty, data.count % one == 0 else { return nil }
        networks = data.withUnsafeBytes { bytes in
            var at = 0
            return (0..<data.count / one).map { _ in
                Self.sizes.map { size in
                    [Float](unsafeUninitializedCapacity: size) { out, count in
                        guard let out = out.baseAddress else { return }
                        var i = 0
                        while i < size {
                            let half = bytes.loadUnaligned(fromByteOffset: at, as: UInt16.self)
                            (out + i).initialize(to: Self.float(UInt16(littleEndian: half)))
                            at += 2
                            i += 1
                        }
                        count = size
                    }
                }
            }
        }
    }

    // Float16 isn't there on every machine the tests run on.
    private static func float(_ half: UInt16) -> Float {
        let sign: UInt32 = half & 0x8000 == 0 ? 0 : 1 << 31
        let exponent = UInt32(half >> 10) & 31
        let fraction = UInt32(half) & 1023
        if exponent == 0 {
            let small = Float(fraction) * 0x1p-24
            return sign == 0 ? small : -small
        }
        return Float(bitPattern: sign | (exponent + 112) << 23 | fraction << 13)
    }

    // The likelihoods of a flattened board's 64 squares (a8 first, 13 each), the networks'
    // averaged. `board` is 256x256, 0..255. Only `squares` are read; the others stay 0.
    func classify(_ board: [Float], squares: [Int] = Array(0..<64)) -> [Float] {
        var out = [Float](repeating: 0, count: 64 * Self.classes)
        let room = Rooms()
        // A few tiles at a time, so the numbers stay in the processor's cache.
        for from in stride(from: 0, to: squares.count, by: Rooms.tiles) {
            let some = Array(squares[from..<min(squares.count, from + Rooms.tiles)])
            room.fill(board, some)
            for network in networks {
                let p = Self.run(network, some.count, room)
                for (t, s) in some.enumerated() {
                    for c in 0..<Self.classes {
                        out[s * Self.classes + c] += p[t * Self.classes + c] / Float(networks.count)
                    }
                }
            }
        }
        return out
    }

    // MARK: The layers

    // Memory for one batch, used again for the next.
    private final class Rooms {
        static let tiles = 16
        // Each convolution's input: planes with a border of zeros, so no window needs an edge
        // test. Channel by channel, and in each channel tile by tile: the borders lie at the same
        // places whatever the number of tiles, so nothing is ever written over them.
        let input1 = Scratch<Float>(tiles * 34 * 34)
        let input2 = Scratch<Float>(32 * tiles * 18 * 18)
        let input3 = Scratch<Float>(64 * tiles * 10 * 10)
        let features = Scratch<Float>(1024 * tiles)
        let hidden = Scratch<Float>(256 * tiles)
        let scores = Scratch<Float>(classes * tiles)
        // The largest any convolution needs: the second's windows, the first's sums.
        let windows = Scratch<Float>(32 * 9 * tiles * 18 * 18)
        let sums = Scratch<Float>(32 * tiles * 34 * 34)
        let pooled = Scratch<Float>(32 * tiles * 34 * 34)

        // Puts the tiles of some squares (at most `tiles`) in the first layer's input.
        func fill(_ board: [Float], _ squares: [Int]) {
            board.withUnsafeBufferPointer { board in
                for (t, s) in squares.enumerated() {
                    times(tile) { y in
                        let row = ((s / 8) * tile + y) * 8 * tile + (s % 8) * tile
                        let to = input1.at + (t * 34 + y + 1) * 34 + 1
                        times(tile) { x in to[x] = board[row + x] / 255 }
                    }
                }
            }
        }
    }

    private static func run(_ net: [[Float]], _ tiles: Int, _ room: Rooms) -> [Float] {
        convolve(
            room.input1.at, from: 1, side: 32, tiles, net[0], net[1], to: 32, room,
            into: room.input2.at, every: 1
        ) { channel, t, y in ((channel * tiles + t) * 18 + y + 1) * 18 + 1 }
        convolve(
            room.input2.at, from: 32, side: 16, tiles, net[2], net[3], to: 64, room,
            into: room.input3.at, every: 1
        ) { channel, t, y in ((channel * tiles + t) * 10 + y + 1) * 10 + 1 }
        // The dense layers want one row for each feature and one column for each tile.
        convolve(
            room.input3.at, from: 64, side: 8, tiles, net[4], net[5], to: 64, room,
            into: room.features.at, every: tiles
        ) { channel, t, y in (channel * 4 + y) * 4 * tiles + t }
        dense(room.features.at, 1024, tiles, net[6], net[7], room.hidden.at)
        Vec.positive(room.hidden.at, room.hidden.at, 256 * tiles)
        dense(room.hidden.at, 256, tiles, net[8], net[9], room.scores.at)

        return (0..<tiles).flatMap { t -> [Float] in
            let scores = (0..<classes).map { Double(room.scores.at[$0 * tiles + t]) }
            let top = scores.max() ?? 0
            let likely = scores.map { exp($0 - top) }
            let total = likely.reduce(0, +)
            return likely.map { Float($0 / total) }
        }
    }

    // A convolution with its ReLU and pooling: `from` channels of side x side in, `to` of half
    // that side out, each row of them written where `place` says (channel, tile, row).
    private static func convolve(
        _ input: UnsafePointer<Float>, from: Int, side: Int, _ tiles: Int, _ weights: [Float],
        _ bias: [Float], to: Int, _ room: Rooms, into out: UnsafeMutablePointer<Float>,
        every step: Int, place: (Int, Int, Int) -> Int
    ) {
        let s = side + 2
        let plane = tiles * s * s
        // A window's nine pixels lie at fixed distances from its first, so the matrix of all the
        // windows is the planes themselves, moved along by each distance. Windows over a border
        // are worked out for nothing and never read.
        let n = plane - 2 * s - 2
        let windows = room.windows.at
        times(from) { c in
            times(9) { k in
                (windows + (c * 9 + k) * n).update(
                    from: input + c * plane + (k / 3) * s + k % 3, count: n)
            }
        }
        let sums = room.sums.at
        Vec.product(weights, windows, sums, rows: to, inner: from * 9, columns: n)
        for o in 0..<to { Vec.add(sums + o * n, bias[o], sums + o * n, n) }
        // The largest of each 2x2 block: of a sum and the next, then of that and the row below.
        let pooled = room.pooled.at
        Vec.larger(sums, sums + 1, pooled, to * n - 1)
        Vec.larger(pooled, pooled + s, sums, to * n - 1 - s)
        times(to) { o in
            times(tiles) { t in
                times(side / 2) { y in
                    Vec.positive(
                        sums + o * n + (t * s + 2 * y) * s, every: 2, out + place(o, t, y),
                        every: step, side / 2)
                }
            }
        }
    }

    // `x` and `out` have a row for each number and a column for each tile.
    private static func dense(
        _ x: UnsafePointer<Float>, _ count: Int, _ tiles: Int, _ weights: [Float], _ bias: [Float],
        _ out: UnsafeMutablePointer<Float>
    ) {
        Vec.product(weights, x, out, rows: bias.count, inner: count, columns: tiles)
        for o in 0..<bias.count { Vec.add(out + o * tiles, bias[o], out + o * tiles, tiles) }
    }
}
