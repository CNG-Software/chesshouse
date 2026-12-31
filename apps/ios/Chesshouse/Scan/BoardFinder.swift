// Finds a printed board in a picture, tilted or seen at an angle, and flattens it. The Swift twin
// of packages/scan/src/quad.ts, the REFERENCE: the same steps and constants, so that both end up
// on the same corners (BoardReaderTests, on fixtures/scan/).
//
// A chessboard is the one thing on a page whose 64 squares alternate light and dark. So `seeds`
// slides that pattern over a tiny copy of the picture, at every size and place and at a few
// tilts; `refine` then moves the four corners by ever smaller steps to where the pattern fits
// best and light meets dark most sharply. Pieces and hatching don't matter: squares are compared
// by their corners, where a piece seldom reaches, on a slightly blurred copy.
//
// The website's loops over points and pixels are written here as arithmetic on whole rows
// (VectorMath.swift), for the owner's Debug builds. Pixels are worked on as Doubles but rounded
// to Float wherever the website stores them in a Float32Array. Pure Foundation, Linux-safe.
import Foundation

// A grey picture, 0 (black) to 255 (white), row by row.
struct GrayPicture: Sendable {
    var data: [Float]
    let width: Int
    let height: Int
}

struct ScanPoint: Equatable, Sendable {
    var x: Double
    var y: Double
}

// The board's four outer corners, clockwise from the top left of the board as it was printed.
struct Quad: Equatable {
    var a: ScanPoint
    var b: ScanPoint
    var c: ScanPoint
    var d: ScanPoint

    var points: [ScanPoint] { [a, b, c, d] }

    func each(_ f: (ScanPoint) -> ScanPoint) -> Quad { Quad(a: f(a), b: f(b), c: f(c), d: f(d)) }
    func scaled(_ k: Double) -> Quad { each { ScanPoint(x: $0.x * k, y: $0.y * k) } }

    // Between a part of a picture and the whole.
    func moved(right: Int, down: Int) -> Quad {
        each { ScanPoint(x: $0.x + Double(right), y: $0.y + Double(down)) }
    }

    // The same place with the first corner moved on by `turns` quarter turns.
    func turned(_ turns: Int) -> Quad {
        let p = points
        return Quad(
            a: p[turns % 4], b: p[(1 + turns) % 4], c: p[(2 + turns) % 4], d: p[(3 + turns) % 4])
    }

    // The side of a square with the quad's area.
    var side: Double {
        let cross = (c.x - a.x) * (d.y - b.y) - (d.x - b.x) * (c.y - a.y)
        return (abs(cross) / 2).squareRoot()
    }

    // The quad moved a step every way worth trying: as a whole, sized, stretched, turned, by one
    // corner, and by one side.
    func neighbours(_ step: Double) -> [Quad] {
        let cx = (a.x + b.x + c.x + d.x) / 4
        let cy = (a.y + b.y + c.y + d.y) / 4
        let r = (step / side) * 1.4
        let ways = [(step, 0.0), (-step, 0.0), (0.0, step), (0.0, -step)]
        var out: [Quad] = []
        out.reserveCapacity(44)
        for (x, y) in ways { out.append(each { ScanPoint(x: $0.x + x, y: $0.y + y) }) }
        for k in [1 + r, 1 - r] {
            out.append(each { ScanPoint(x: cx + ($0.x - cx) * k, y: cy + ($0.y - cy) * k) })
            out.append(each { ScanPoint(x: cx + ($0.x - cx) * k, y: $0.y) })
            out.append(each { ScanPoint(x: $0.x, y: cy + ($0.y - cy) * k) })
        }
        for t in [r, -r] {
            out.append(each { ScanPoint(x: $0.x - ($0.y - cy) * t, y: $0.y + ($0.x - cx) * t) })
        }
        let corners: [WritableKeyPath<Quad, ScanPoint>] = [\.a, \.b, \.c, \.d]
        for i in 0..<4 {
            for (x, y) in ways {
                var one = self
                one[keyPath: corners[i]].x += x
                one[keyPath: corners[i]].y += y
                out.append(one)
                one[keyPath: corners[(i + 1) % 4]].x += x
                one[keyPath: corners[(i + 1) % 4]].y += y
                out.append(one)
            }
        }
        return out
    }

    // The same board one square over, each way. The pattern almost fits there too, the other way
    // round, so a place is only trusted once these fit worse.
    var shifted: [Quad] {
        let m = Projection(self)
        let e = 1.0 / 8
        return [(e, 0.0), (-e, 0.0), (0.0, e), (0.0, -e)].map { u, v in
            Quad(
                a: m.point(u, v), b: m.point(1 + u, v), c: m.point(1 + u, 1 + v),
                d: m.point(u, 1 + v)
            ).turned(1)
        }
    }
}

// The projective map from the unit square (0,0 = first corner, 1,0 = second) onto a quad.
struct Projection {
    let m: (Double, Double, Double, Double, Double, Double, Double, Double)

    // The unit square itself: points are given in pixels.
    static let flat = Projection(m: (1, 0, 0, 0, 1, 0, 0, 0))

    private init(m: (Double, Double, Double, Double, Double, Double, Double, Double)) {
        self.m = m
    }

    init(_ q: Quad) {
        let (a, b, c, d) = (q.a, q.b, q.c, q.d)
        let dx1 = b.x - c.x
        let dx2 = d.x - c.x
        let sx = a.x - b.x + c.x - d.x
        let dy1 = b.y - c.y
        let dy2 = d.y - c.y
        let sy = a.y - b.y + c.y - d.y
        let det = dx1 * dy2 - dx2 * dy1
        let g = (sx * dy2 - dx2 * sy) / det
        let h = (dx1 * sy - sx * dy1) / det
        m = (
            b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y,
            d.y - a.y + h * d.y, a.y, g, h
        )
    }

    // False for four points that aren't the corners of a convex shape in their order (a corner
    // dragged across the board): no picture of a square looks like that, and its points would
    // lie at infinity, or nowhere.
    var isSound: Bool {
        [m.0, m.1, m.2, m.3, m.4, m.5].allSatisfy(\.isFinite)
            && [m.6, m.7, m.6 + m.7].allSatisfy { $0 > -1 && $0.isFinite }
    }

    func point(_ u: Double, _ v: Double) -> ScanPoint {
        let w = m.6 * u + m.7 * v + 1
        return ScanPoint(x: (m.0 * u + m.1 * v + m.2) / w, y: (m.3 * u + m.4 * v + m.5) / w)
    }
}

// MARK: - The picture and its copies

// A picture being searched, with the shrunk and blurred copies of it made so far: every refine()
// looks at the same few. Used by one read, on one thread.
final class Plane {
    let width: Int
    let height: Int
    private let room: Scratch<Double>
    private var small: [Int: (plane: Plane, scale: Double)] = [:]
    private var soft: [Int: Plane] = [:]
    // The rows as columns, for working across the picture.
    private var sideways: Plane?

    var pixels: Room { room.at }

    init(width: Int, height: Int) {
        self.width = width
        self.height = height
        room = Scratch(width * height)
    }

    convenience init(_ picture: GrayPicture) {
        self.init(width: picture.width, height: picture.height)
        picture.data.withUnsafeBufferPointer { data in
            guard let from = data.baseAddress, data.count >= width * height else { return }
            Vec.widen(from, pixels, width * height)
        }
    }

    // A part of the picture.
    func part(left: Int, top: Int, width w: Int, height h: Int) -> Plane {
        let out = Plane(width: w, height: h)
        for y in 0..<h {
            (out.pixels + y * w).update(from: pixels + (top + y) * width + left, count: w)
        }
        return out
    }

    // The picture with a place painted out, so the next search looks elsewhere.
    func without(_ quad: Quad) -> Plane {
        let out = part(left: 0, top: 0, width: width, height: height)
        let xs = quad.points.map(\.x)
        let ys = quad.points.map(\.y)
        func pixel(_ v: Double, _ most: Int) -> Int { Int(max(0, min(Double(most), v))) }
        let left = pixel((xs.min() ?? 0).rounded(.down), width)
        let right = pixel((xs.max() ?? 0).rounded(.up), width)
        let top = pixel((ys.min() ?? 0).rounded(.down), height)
        let bottom = pixel((ys.max() ?? 0).rounded(.up), height)
        for y in top..<max(top, bottom) {
            Vec.fill(out.pixels + y * width + left, 128, right - left)
        }
        return out
    }

    private func transposed() -> Plane {
        let out = Plane(width: height, height: width)
        Vec.transpose(pixels, rows: height, columns: width, out.pixels)
        return out
    }

    // A copy no larger than `most` on its long side; each pixel is the average of what it covers.
    func shrunk(to most: Int) -> (plane: Plane, scale: Double) {
        if let done = small[most] { return done }
        let scale = min(1, Double(most) / Double(max(width, height)))
        guard scale < 1 else { return (self, 1) }
        let w = max(8, Int((Double(width) * scale + 0.5).rounded(.down)))
        let h = max(8, Int((Double(height) * scale + 0.5).rounded(.down)))
        let columns = sideways ?? transposed()
        sideways = columns
        let done = (columns.squeezed(to: w).transposed().squeezed(to: h), scale)
        small[most] = done
        return done
    }

    // `rows` rows, each the average of the rows it covers.
    private func squeezed(to rows: Int) -> Plane {
        let out = Plane(width: width, height: rows)
        let some = Scratch<Double>(width)
        for i in 0..<rows {
            let from = Double(i * height) / Double(rows)
            let to = Double((i + 1) * height) / Double(rows)
            let sum = out.pixels + i * width
            for j in Int(from)..<min(height, Int(to.rounded(.up))) {
                let share = (min(to, Double(j + 1)) - max(from, Double(j))) / (to - from)
                Vec.scale(pixels + j * width, share, some.at, width)
                Vec.add(sum, some.at, sum, width)
            }
        }
        Vec.roundToFloat(out.pixels, width * rows)
        return out
    }

    // Box blur with clamped edges.
    func blurred(_ r: Int) -> Plane {
        if let done = soft[r] { return done }
        let columns = sideways ?? transposed()
        sideways = columns
        let done = columns.blurredDown(r).transposed().blurredDown(r)
        soft[r] = done
        return done
    }

    private func blurredDown(_ r: Int) -> Plane {
        let out = Plane(width: width, height: height)
        let sum = Scratch<Double>(width)
        let change = Scratch<Double>(width)
        func row(_ y: Int) -> Room { pixels + min(height - 1, max(0, y)) * width }
        for y in -r...r { Vec.add(sum.at, row(y), sum.at, width) }
        for y in 0..<height {
            Vec.divide(sum.at, Double(2 * r + 1), out.pixels + y * width, width)
            Vec.subtract(row(y + r + 1), row(y - r), change.at, width)
            Vec.add(sum.at, change.at, sum.at, width)
        }
        Vec.roundToFloat(out.pixels, width * height)
        return out
    }
}

// Reads a picture's brightness at a fixed set of points of the unit square, through any
// projection: between the four pixels nearest to each.
final class Probe {
    let count: Int
    let u: Room
    let v: Room
    let values: Room  // the answer to the last read()
    private let room: Scratch<Double>

    init(_ count: Int) {
        self.count = count
        room = Scratch(count * 12)
        (u, v, values) = (room.at, room.at + count, room.at + 2 * count)
    }

    convenience init(_ points: [(u: Double, v: Double)]) {
        self.init(points.count)
        for (i, p) in points.enumerated() { (u[i], v[i]) = (p.u, p.v) }
    }

    // `projection` must be sound.
    func read(_ plane: Plane, _ projection: Projection) {
        let n = count
        let m = projection.m
        func block(_ i: Int) -> Room { room.at + (3 + i) * n }
        let (w, x, y, fx, fy) = (block(0), block(1), block(2), block(3), block(4))
        Vec.mix(u, m.6, v, m.7, w, n)
        Vec.add(w, 1, w, n)
        func place(_ a: Double, _ b: Double, _ c: Double, _ most: Int, _ out: Room, _ part: Room) {
            Vec.mix(u, a, v, b, out, n)
            Vec.add(out, c, out, n)
            Vec.divide(out, w, out, n)
            Vec.add(out, -0.5, out, n)
            Vec.clip(out, 0, Double(most) - 1.001, out, n)
            Vec.fraction(out, part, n)
            Vec.subtract(out, part, out, n)
        }
        place(m.0, m.1, m.2, plane.width, x, fx)
        place(m.3, m.4, m.5, plane.height, y, fy)

        let (index, gx, gy) = (w, block(5), block(6))
        Vec.mix(y, Double(plane.width), x, 1, index, n)
        Vec.scale(fx, -1, gx, n)
        Vec.add(gx, 1, gx, n)
        Vec.scale(fy, -1, gy, n)
        Vec.add(gy, 1, gy, n)
        let (left, right, above, below) = (x, y, block(7), block(8))
        Vec.pick(plane.pixels, index, left, n)
        Vec.pick(plane.pixels + 1, index, right, n)
        Vec.blend(left, gx, right, fx, above, n)
        Vec.pick(plane.pixels + plane.width, index, left, n)
        Vec.pick(plane.pixels + plane.width + 1, index, right, n)
        Vec.blend(left, gx, right, fx, below, n)
        Vec.blend(above, gy, below, fy, values, n)
    }
}

// MARK: - Finding the board

struct Place {
    let quad: Quad
    let fit: Double
}

// One read's search for boards. It keeps its probes, so trying a place takes no memory.
final class BoardFinder {
    private static let within = [0.15, 0.85]  // where a square's own colour shows, along each side
    private static let clear = 2.5  // the least difference in brightness that counts
    private static let most = 25.0

    // MARK: How well a place fits

    // The four points of every square, by point and then by square (a8 first).
    private let squares = Probe(squarePoints())
    private let tone = Scratch<Double>(64)
    // The 112 neighbouring pairs: the square that should be light, and the dark one.
    private let light = Scratch<Double>(112)
    private let dark = Scratch<Double>(112)
    private let difference = Scratch<Double>(112)
    private let other = Scratch<Double>(112)
    private let score = Scratch<Double>(112)
    private let edges: Probe
    private let edge: Scratch<Double>

    init() {
        var n = 0
        for r in 0..<8 {
            for c in 0..<8 {
                let at = r * 8 + c
                for next in [c < 7 ? at + 1 : nil, r < 7 ? at + 8 : nil] {
                    guard let next else { continue }
                    let lightFirst = (r + c) % 2 == 0
                    light.at[n] = Double(lightFirst ? at : next)
                    dark.at[n] = Double(lightFirst ? next : at)
                    n += 1
                }
            }
        }
        edges = Probe(Self.edgePoints())
        edge = Scratch(edges.count / 2)
    }

    private static func squarePoints() -> [(u: Double, v: Double)] {
        var points: [(u: Double, v: Double)] = []
        for dv in within {
            for du in within {
                for s in 0..<64 {
                    points.append((u: (Double(s % 8) + du) / 8, v: (Double(s / 8) + dv) / 8))
                }
            }
        }
        return points
    }

    // How well the alternating pattern fits: the share of the 112 neighbouring pairs whose light
    // square is the lighter (0..1), plus up to 0.25 for how clearly. Negative the other way
    // round, which is a board turned a quarter.
    func patternFit(_ plane: Plane, _ quad: Quad) -> Double {
        let m = Projection(quad)
        guard m.isSound else { return -.infinity }
        squares.read(plane, m)
        let v = squares.values
        Vec.add(v, v + 64, tone.at, 64)
        Vec.add(tone.at, v + 128, tone.at, 64)
        Vec.add(tone.at, v + 192, tone.at, 64)
        Vec.divide(tone.at, 4, tone.at, 64)
        Vec.roundToFloat(tone.at, 64)
        Vec.pick(tone.at, light.at, difference.at, 112)
        Vec.pick(tone.at, dark.at, other.at, 112)
        Vec.subtract(difference.at, other.at, difference.at, 112)
        Self.pairScores(difference.at, other.at, score.at, 112)
        return Vec.sum(score.at, 112) / 112
    }

    // `d`: how much lighter the light square of each pair is. Up to 0.25 for that, and 1 more
    // when it is clear (less, the other way round).
    private static func pairScores(_ d: Numbers, _ some: Room, _ out: Room, _ n: Int) {
        Vec.clip(d, -most, most, out, n)
        Vec.divide(out, 100, out, n)
        Vec.side(d, of: clear.nextUp, 0.5, some, n)  // 0.5 above `clear`, not at it
        Vec.add(out, some, out, n)
        Vec.side(d, of: -clear, 0.5, some, n)
        Vec.add(out, some, out, n)
    }

    // Points just beside each of the 14 inner lines, near the squares' corners: first the ones
    // that should be the lighter, then those across the line from them.
    private static func edgePoints() -> [(u: Double, v: Double)] {
        let along = [0.08, 0.16, 0.24, 0.76, 0.84, 0.92]
        let beside = 0.07
        var lighter: [(u: Double, v: Double)] = []
        var darker: [(u: Double, v: Double)] = []
        for i in 1..<8 {
            let before = (Double(i) - beside) / 8
            let after = (Double(i) + beside) / 8
            for j in 0..<8 {
                let (one, two) = (i + j) % 2 == 1 ? (before, after) : (after, before)
                for a in along {
                    let t = (Double(j) + a) / 8
                    lighter += [(one, t), (t, one)]
                    darker += [(two, t), (t, two)]
                }
            }
        }
        return lighter + darker
    }

    // How sharply light turns to dark on the inner lines. This is what places the corners to
    // within a fraction of a pixel.
    private func sharpness(_ plane: Plane, _ quad: Quad) -> Double {
        let m = Projection(quad)
        guard m.isSound else { return -.infinity }
        edges.read(plane, m)
        let n = edges.count / 2
        Vec.subtract(edges.values, edges.values + n, edge.at, n)
        Vec.clip(edge.at, -1000, 60, edge.at, n)
        return Vec.sum(edge.at, n) / Double(n)
    }

    // MARK: Moving the corners

    private static let tries = 12  // steps of one size, at most

    private func climb(_ quad: Quad, from: Double, to: Double, score: (Quad) -> Double) -> Quad {
        var best = quad
        var top = score(quad)
        var step = from
        while step >= to, step > 0 {
            for _ in 0..<Self.tries {
                var next: Quad?
                for q in best.neighbours(step) {
                    let s = score(q)
                    if s > top {
                        top = s
                        next = q
                    }
                }
                guard let next else { break }
                best = next
            }
            step /= 2
        }
        return best
    }

    private static let refineSize = 700

    // The corners moved onto the board, and how well the pattern fits there.
    func refine(_ plane: Plane, _ quad: Quad) -> Place {
        guard Projection(quad).isSound else { return Place(quad: quad, fit: -.infinity) }
        let (small, scale) = plane.shrunk(to: Self.refineSize)
        let square = (quad.side * scale) / 8
        // Never wider than the picture: a quad worked out past a slanted edge can be huge.
        func radius(_ part: Double) -> Int {
            max(1, Int(min(Double(Self.refineSize), (square / part + 0.5).rounded(.down))))
        }
        let soft = small.blurred(radius(9))
        let fine = small.blurred(radius(22))
        var q = quad.scaled(scale)
        q = climb(q, from: square / 3, to: square / 24) { patternFit(soft, $0) }
        q = climb(q, from: square / 8, to: square / 100) {
            sharpness(fine, $0) + 20 * min(1, patternFit(soft, $0))
        }
        return Place(quad: q.scaled(1 / scale), fit: patternFit(soft, q))
    }

    // MARK: Where to look

    static let tilts = [0.0, -3, 3, -6, 6, -9, 9]  // degrees
    private static let seedSize = 96
    private static let smallest = 0.3  // of the picture's short side

    // Where a board might be: the best place at each tilt, the likeliest first. A board turned a
    // quarter comes back turned, so the pattern always fits the right way round (its fit is
    // positive).
    func seeds(_ plane: Plane, tilts: [Double] = tilts) -> [Place] {
        let (tiny, scale) = plane.shrunk(to: Self.seedSize)
        let soft = tiny.blurred(1)
        let (width, height) = (Double(soft.width), Double(soft.height))
        var out: [Place] = []
        for tilt in tilts {
            let cosine = cos((tilt * .pi) / 180)
            let sine = sin((tilt * .pi) / 180)
            let straight = tilt == 0 ? soft : Self.straightened(soft, cosine, sine)
            let (x, y, side, fit) = Self.bestPlace(straight)
            if fit == 0 { continue }
            func corner(_ x: Double, _ y: Double) -> ScanPoint {
                let dx = x - width / 2
                let dy = y - height / 2
                return ScanPoint(
                    x: width / 2 + dx * cosine - dy * sine, y: height / 2 + dx * sine + dy * cosine)
            }
            let quad = Quad(
                a: corner(x, y), b: corner(x + side, y), c: corner(x + side, y + side),
                d: corner(x, y + side))
            let upright = fit < 0 ? quad.turned(1) : quad
            out.append(Place(quad: upright.scaled(1 / scale), fit: abs(fit)))
        }
        return out.likeliestFirst()
    }

    // The picture turned about its centre so that a board tilted by `cosine`, `sine` stands
    // straight.
    private static func straightened(_ plane: Plane, _ cosine: Double, _ sine: Double) -> Plane {
        let (width, height) = (plane.width, plane.height)
        let (w, h) = (Double(width), Double(height))
        let probe = Probe(width * height)
        times(width * height) { i in
            let dx = Double(i % width) + 0.5 - w / 2
            let dy = Double(i / width) + 0.5 - h / 2
            probe.u[i] = w / 2 + dx * cosine - dy * sine
            probe.v[i] = h / 2 + dx * sine + dy * cosine
        }
        probe.read(plane, .flat)
        let out = Plane(width: width, height: height)
        out.pixels.update(from: probe.values, count: width * height)
        Vec.roundToFloat(out.pixels, width * height)
        return out
    }

    // The upright square, of any size and on whole pixels, that the pattern fits best (`fit` as
    // patternFit: negative for a board turned a quarter, 0 when there is none).
    //
    // A square's brightness is a weighted sum of pixels whose weights are a product of one for
    // the row and one for the column. So for each size, the brightness of all 64 squares at all
    // places at once is a matrix product: rows' weights x picture x columns' weights.
    private static func bestPlace(_ plane: Plane)
        -> (x: Double, y: Double, side: Double, fit: Double)
    {
        let (width, height) = (plane.width, plane.height)
        let short = Double(min(width, height))
        let sideways = Scratch<Double>(width * height)
        Vec.transpose(plane.pixels, rows: height, columns: width, sideways.at)
        var best = (x: 0.0, y: 0.0, side: 0.0, fit: 0.0)
        var side = short
        while side >= short * smallest {
            let step = max(1, Int((side / 24 + 0.5).rounded(.down)))
            func places(_ length: Int) -> Int {
                Int(((Double(length) + 0.01 - side) / Double(step)).rounded(.down)) + 1
            }
            let across = weights(places: places(width), step: step, side: side, over: width)
            let down = weights(places: places(height), step: step, side: side, over: height)
            let (nx, ny) = (across.places, down.places)
            if nx > 0, ny > 0 {
                let fits = fits(plane, sideways.at, across, down)
                times(nx * ny) { i in
                    let fit = fits.at[i]
                    if fit.magnitude > best.fit.magnitude {
                        best = (Double(i % nx * step), Double(i / nx * step), side, fit)
                    }
                }
            }
            side *= 0.93
        }
        return best
    }

    // For the eight squares of a side at each place along it, how much each pixel counts: a row
    // of `over` weights for square 0 at every place, then for square 1, and so on.
    private struct Weights {
        let table: Scratch<Double>
        let places: Int
    }

    private static func weights(places: Int, step: Int, side: Double, over length: Int) -> Weights {
        // How far each sample point lies from the corner.
        let points = (0..<16).map { i in
            max(0, ((Double(i / 2) + within[i % 2]) * side) / 8 - 0.5)
        }
        // On a very narrow picture the last point can fall outside; those places are left out.
        let room = length - 2 - Int(points[15])
        let fitting = room < 0 ? 0 : max(0, min(places, room / step + 1))
        let table = Scratch<Double>(8 * fitting * length)
        for (i, point) in points.enumerated() {
            let whole = Int(point)
            let share = point - Double(whole)
            // Every second square is counted negative: a pair's difference is then a sum.
            let sign = i / 2 % 2 == 0 ? 0.5 : -0.5
            times(fitting) { place in
                let at = (i / 2 * fitting + place) * length + place * step + whole
                table.at[at] += sign * (1 - share)
                table.at[at + 1] += sign * share
            }
        }
        return Weights(table: table, places: fitting)
    }

    // The pattern's fit at every place, row by row.
    private static func fits(
        _ plane: Plane, _ sideways: Numbers, _ across: Weights, _ down: Weights
    ) -> Scratch<Double> {
        let (nx, ny) = (across.places, down.places)
        let (columns, rows) = (8 * nx, 8 * ny)
        // The weights go on the left both times: they are mostly zeros, which the plain
        // product skips.
        let part = Scratch<Double>(columns * plane.height)
        Vec.product(
            across.table.at, sideways, part.at, rows: columns, inner: plane.width,
            columns: plane.height)
        let upright = Scratch<Double>(columns * plane.height)
        Vec.transpose(part.at, rows: columns, columns: plane.height, upright.at)
        // Row by row: square row 0 at every place down, ...; in a row, column 0 at every place
        // across, ...
        let tone = Scratch<Double>(rows * columns)
        Vec.product(
            down.table.at, upright.at, tone.at, rows: rows, inner: plane.height, columns: columns)
        Vec.roundToFloat(tone.at, rows * columns)

        let out = Scratch<Double>(nx * ny)
        let pairs = Scratch<Double>(rows * columns)
        let some = Scratch<Double>(rows * columns)
        let scores = Scratch<Double>(rows * columns)
        // Adds up each place's scores: over the squares of a column, then over `across` columns.
        func collect(rows: Int, columns across: Int) {
            let block = ny * columns
            for r in 1..<rows { Vec.add(scores.at, scores.at + r * block, scores.at, block) }
            times(ny) { y in
                times(across) { c in
                    Vec.add(out.at + y * nx, scores.at + y * columns + c * nx, out.at + y * nx, nx)
                }
            }
        }
        // Each square with the one on its right (past the last column: not a pair, not
        // collected), then with the one below it.
        let beside = rows * columns - nx
        Vec.add(tone.at, tone.at + nx, pairs.at, beside)
        pairScores(pairs.at, some.at, scores.at, beside)
        collect(rows: 8, columns: 7)
        let below = 7 * ny * columns
        Vec.add(tone.at, tone.at + ny * columns, pairs.at, below)
        pairScores(pairs.at, some.at, scores.at, below)
        collect(rows: 7, columns: 8)
        Vec.divide(out.at, 112, out.at, nx * ny)
        return out
    }

    // MARK: The board alone

    // The board seen straight on: size x size, each pixel the average of what it covers.
    static func flatten(_ plane: Plane, _ quad: Quad, size: Int) -> [Float] {
        let m = Projection(quad)
        var out = [Float](repeating: 128, count: size * size)
        guard m.isSound, size > 0 else { return out }
        let n = Int(max(1, min(8, (quad.side / Double(size)).rounded(.up))))
        // One row of points at a time: `n` for each of its pixels.
        let probe = Probe(n * size)
        func point(_ pixel: Int, _ i: Int) -> Double {
            (Double(pixel) + (Double(i) + 0.5) / Double(n)) / Double(size)
        }
        for i in 0..<n {
            for x in 0..<size { probe.u[i * size + x] = point(x, i) }
        }
        let sum = Scratch<Double>(size)
        out.withUnsafeMutableBufferPointer { out in
            guard let out = out.baseAddress else { return }
            times(size) { y in
                sum.clear()
                times(n) { j in
                    Vec.fill(probe.v, point(y, j), n * size)
                    probe.read(plane, m)
                    times(n) { i in Vec.add(sum.at, probe.values + i * size, sum.at, size) }
                }
                Vec.divide(sum.at, Double(n * n), sum.at, size)
                Vec.narrow(sum.at, out + y * size, size)
            }
        }
        return out
    }
}

extension Array where Element == Place {
    // Equal fits keep their order, as JavaScript's sort does.
    func likeliestFirst() -> [Place] {
        enumerated().sorted {
            ($0.element.fit, -$0.offset) > ($1.element.fit, -$1.offset)
        }.map(\.element)
    }
}
