// A picture of a printed chess diagram -> the position on it. Everything happens on the device.
// The Swift twin of packages/scan/src/read.ts, the REFERENCE: BoardReaderTests holds it to the
// same answers on fixtures/scan/. The user always checks the read before it's used. Pure
// Foundation, Linux-safe.
import Foundation

struct BoardRead: Sendable {
    // False when nothing in the picture looks like a board: the placement is then empty,
    // `corners` is a square in the middle, and the screen asks the user to place them (or to
    // set the position up by hand).
    let found: Bool
    // The board's four outer corners in the picture's pixels, clockwise from the top left of the
    // board as it was printed.
    let corners: [ScanPoint]
    // FEN piece placement, already turned so White's side is rank 1.
    let placement: String
    // The diagram was drawn from Black's side (guessed from the pawns), so `placement` was
    // turned.
    let fromBlack: Bool
    // How sure the reader is of each square, 0..1, in the placement's order: a8, b8 ... h1.
    let sure: [Double]
    // Every square is sure and each side has exactly one king.
    let reliable: Bool
}

enum BoardReader {
    // Pictures are shrunk to this before reading: enough detail for a whole page, quick on a
    // phone.
    static let pictureSize = 1600
    // Below this a square is marked for the user to check.
    static let sure = 0.7

    private static let fits = 0.9  // patternFit from which a place is a board
    // Mean sureness of all 64 squares: boards read at 0.85 and up, text at 0.5.
    private static let legible = 0.75
    private static let perfect = 1.24  // no place fits better than this
    // Mean sureness of the pieces from which a read needs no look upside down.
    private static let confident = 0.9
    // The least likelihood at which a missing king is put on a square.
    private static let maybeKing = 0.15
    private static let reach = 1.75  // squares a corner placed by hand may be moved
    private static let smallestBoard = 32  // pixels a side
    private static let pawns = (white: label("P"), black: label("p"))
    private static let handful = 5
    private static let kings = [label("K"), label("k")]

    private static func label(_ piece: Character) -> Int {
        TileModel.labels.firstIndex(of: piece) ?? 0
    }

    // Reads the diagram in a picture. With `corners` (the user placed them) that place is read,
    // moved onto a board seen right there (fingers are a square or so off); without, the board
    // is looked for.
    //
    // A picture or a set of corners too small to hold 64 squares is no board: the search's steps
    // are fractions of a square, so they would shrink to nothing and never end. Nor are corners
    // that don't make a convex shape in their order.
    static func read(_ model: TileModel, _ picture: GrayPicture, corners: [ScanPoint]? = nil)
        -> BoardRead
    {
        guard min(picture.width, picture.height) >= smallestBoard,
            picture.data.count == picture.width * picture.height
        else { return toRead(nothing, middle(picture), found: false) }
        let plane = Plane(picture)
        let finder = BoardFinder()

        if let corners {
            guard corners.count == 4 else {
                return toRead(nothing, middle(picture), found: false)
            }
            let given = Quad(a: corners[0], b: corners[1], c: corners[2], d: corners[3])
            guard given.side >= Double(smallestBoard), Projection(given).isSound else {
                return toRead(nothing, given, found: false)
            }
            let (named, at) = readTurned(model, plane, snapped(finder, plane, given))
            return toRead(named, at, found: true)
        }

        for small in [false, true] {
            guard let place = small ? findSmall(finder, plane) : findLarge(finder, plane) else {
                continue
            }
            if place.fit < fits { continue }
            let (named, at) = readTurned(model, plane, place.quad)
            guard named.sureness >= legible else { continue }
            // A few evenly spaced lines of text can pass for a small board with a stray piece or
            // none.
            if small, !named.isPosition { continue }
            if !named.isEmpty { return toRead(named, at, found: true) }
            // An empty board is decoration (or a lesson's blank): another on the page is meant.
            if let other = findLarge(finder, plane.without(place.quad)), other.fit >= fits {
                let (second, there) = readTurned(model, plane, other.quad)
                if second.sureness >= legible && !second.isEmpty {
                    return toRead(second, there, found: true)
                }
            }
            return toRead(named, at, found: true)
        }
        return toRead(nothing, middle(picture), found: false)
    }

    // The board alone, seen straight on, for the check screen: size x size, 0...255. Flat grey
    // when `corners` aren't the corners of a convex shape, in order.
    static func flatten(_ picture: GrayPicture, _ corners: [ScanPoint], size: Int = 256) -> [Float]
    {
        guard corners.count == 4, min(picture.width, picture.height) >= 2,
            picture.data.count == picture.width * picture.height
        else { return Array(repeating: 128, count: size * size) }
        let quad = Quad(a: corners[0], b: corners[1], c: corners[2], d: corners[3])
        return BoardFinder.flatten(Plane(picture), quad, size: size)
    }

    // A square in the middle of the picture: a poor guess is harder to drag into place than none.
    private static func middle(_ picture: GrayPicture) -> Quad {
        let half = Double(min(picture.width, picture.height)) * 0.3
        let x = Double(picture.width) / 2
        let y = Double(picture.height) / 2
        return Quad(
            a: ScanPoint(x: x - half, y: y - half), b: ScanPoint(x: x + half, y: y - half),
            c: ScanPoint(x: x + half, y: y + half), d: ScanPoint(x: x - half, y: y + half))
    }

    // MARK: Where the board is

    // A place moved to the neighbouring one, a square over, for as long as that fits better.
    private static func settle(_ finder: BoardFinder, _ plane: Plane, _ place: Place) -> Place {
        var best = place
        for _ in 0..<3 {
            let around = best.quad.shifted.map { finder.refine(plane, $0) }
            let next = around.dropFirst().reduce(around[0]) { $1.fit > $0.fit ? $1 : $0 }
            if next.fit <= best.fit + 0.005 { break }
            best = next
        }
        return best
    }

    // The likeliest place among the first seeds: the first that fits like a board, else the best.
    private static func findLarge(_ finder: BoardFinder, _ plane: Plane) -> Place? {
        var best: Place?
        for seed in finder.seeds(plane).prefix(3) {
            let r = finder.refine(plane, seed.quad)
            if best.map({ r.fit > $0.fit }) ?? true { best = r }
            if r.fit >= fits { break }
        }
        guard let best, best.fit >= fits, best.fit < perfect else { return best }
        return settle(finder, plane, best)
    }

    // A diagram that is small on its page: the same search in nine overlapping parts of the
    // picture, each half its size.
    private static func findSmall(_ finder: BoardFinder, _ plane: Plane) -> Place? {
        let w = plane.width / 2
        let h = plane.height / 2
        func part(_ i: Int) -> (plane: Plane, left: Int, top: Int) {
            let left = (plane.width - w) * (i % 3) / 2
            let top = (plane.height - h) * (i / 3) / 2
            return (plane.part(left: left, top: top, width: w, height: h), left, top)
        }
        var seeds: [(part: Int, seed: Place)] = []
        for i in 0..<9 {
            if let seed = finder.seeds(part(i).plane, tilts: [0, -4, 4]).first {
                seeds.append((i, seed))
            }
        }
        // The likeliest three; the earlier part first when two are equal.
        seeds.sort { ($0.seed.fit, -$0.part) > ($1.seed.fit, -$1.part) }
        var best: Place?
        for (i, seed) in seeds.prefix(3) {
            // Refined within its part, which keeps the detail a whole page would lose.
            let (plane, left, top) = part(i)
            let r = finder.refine(plane, seed.quad)
            if best.map({ r.fit > $0.fit }) ?? true {
                best = Place(quad: r.quad.moved(right: left, down: top), fit: r.fit)
            }
        }
        guard let best, best.fit >= fits else { return nil }
        return best.fit >= perfect ? best : settle(finder, plane, best)
    }

    // Corners placed by hand, moved onto the board they surround: from where they are, or else by
    // looking for a board in that part of the picture. Only that part is used, since a copy of a
    // whole page is too small to show a small diagram's hatching. Left as they are when no board
    // is close by: the user can see something the search can't.
    private static func snapped(_ finder: BoardFinder, _ plane: Plane, _ corners: Quad) -> Quad {
        let most = (corners.side / 8) * reach
        // The pixels the corners span, with that much room around them.
        func span(_ along: [Double], _ length: Int) -> (from: Int, count: Int) {
            let from = max(0, ((along.min() ?? 0) - most).rounded(.down))
            let to = min(Double(length), ((along.max() ?? 0) + most).rounded(.up))
            return to > from ? (Int(from), Int(to) - Int(from)) : (0, 0)
        }
        let (left, w) = span(corners.points.map(\.x), plane.width)
        let (top, h) = span(corners.points.map(\.y), plane.height)
        let upright = finder.patternFit(plane, corners) < 0 ? corners.turned(1) : corners
        guard min(w, h) >= smallestBoard else { return upright }

        let part = plane.part(left: left, top: top, width: w, height: h)
        let placed = upright.moved(right: -left, down: -top)
        func close(_ p: Place) -> Bool {
            p.fit >= fits
                && p.quad.points.allSatisfy { c in
                    placed.points.contains { hypot(c.x - $0.x, c.y - $0.y) <= most }
                }
        }
        let near = finder.refine(part, placed)
        var best = close(near) ? near : nil
        if near.fit < perfect || best == nil, let there = findLarge(finder, part), close(there),
            there.fit > best?.fit ?? -.infinity
        {
            best = there
        }
        return best?.quad.moved(right: left, down: top) ?? upright
    }

    // MARK: What stands on it

    // `mean` is how sure the pieces are on average: empty squares look the same either way up.
    private struct Named {
        let labels: [Int]
        let sure: [Double]
        let mean: Double

        var sureness: Double { sure.reduce(0, +) / 64 }
        var isEmpty: Bool { labels.allSatisfy { $0 == 0 } }
        // More than text is ever taken for: both kings, or a handful of pieces (a king in an
        // unfamiliar typeface may be read as something else).
        var isPosition: Bool {
            kings.allSatisfy(labels.contains) || labels.filter { $0 != 0 }.count >= handful
        }
    }

    // No board: every square empty and unsure.
    private static let nothing = Named(
        labels: Array(repeating: 0, count: 64), sure: Array(repeating: 0, count: 64), mean: 0)

    // The likeliest piece on each square that the rules of chess allow: no pawn on the end
    // ranks, at most one king a side, and a side without one gets it where the networks nearly
    // saw it. Diagrams without kings exist (teaching positions), so none is invented.
    private static func name(_ p: [Float]) -> Named {
        func like(_ s: Int, _ c: Int) -> Double { Double(p[s * TileModel.classes + c]) }
        func best(_ s: Int, kings allowed: Bool) -> Int {
            var top = 0
            for c in 1..<TileModel.classes {
                if !allowed && kings.contains(c) { continue }
                if (c == pawns.white || c == pawns.black) && !(8..<56).contains(s) { continue }
                if like(s, c) > like(s, top) { top = c }
            }
            return top
        }
        var labels = (0..<64).map { best($0, kings: true) }
        let others = (0..<64).map { best($0, kings: false) }
        for king in kings {
            // The square where a king fits best, compared with what else stands there. Never where
            // the other king already is: this one's own square would lose its king for nothing.
            var at = 0
            var gain = -Double.infinity
            for s in 0..<64 where labels[s] == king || !kings.contains(labels[s]) {
                let g = log((like(s, king) + 1e-6) / (like(s, others[s]) + 1e-6))
                if g > gain { (gain, at) = (g, s) }
            }
            for s in 0..<64 where labels[s] == king && s != at { labels[s] = others[s] }
            if like(at, king) >= maybeKing { labels[at] = king }
        }
        let sure = labels.enumerated().map { like($0.offset, $0.element) }
        let pieces = zip(labels, sure).filter { $0.0 != 0 }.map(\.1)
        let mean = pieces.isEmpty ? 0 : pieces.reduce(0, +) / Double(pieces.count)
        return Named(labels: labels, sure: sure, mean: mean)
    }

    private static let unreadable = 0.6  // no board either way up
    private static let looks = 16.0  // squares compared for the upside-down check

    // Reads the board at `quad` as it stands and, unless that is clearly right, upside down (a
    // book photographed from across the table): pieces standing on their heads are read less
    // surely, so some of the squares with pieces decide. A picture on its side needs nothing
    // more here: the finder has already turned it a quarter, one way or the other.
    private static func readTurned(_ model: TileModel, _ plane: Plane, _ quad: Quad) -> (
        Named, Quad
    ) {
        func board(_ quad: Quad) -> [Float] { BoardFinder.flatten(plane, quad, size: 256) }
        let first = name(model.classify(board(quad)))
        if first.mean >= confident || first.isEmpty || first.sureness < unreadable {
            return (first, quad)
        }
        let pieces = (0..<64).filter { first.labels[$0] != 0 }
        let step = max(1, Double(pieces.count) / looks)
        func group(_ i: Int) -> Double { (Double(i) / step).rounded(.down) }
        let some = pieces.enumerated().filter { group($0.offset) != group($0.offset - 1) }
            .map(\.element)
        let over = quad.turned(2)
        let turned = board(over)
        let p = model.classify(turned, squares: some.map { 63 - $0 })
        var upright = 0.0
        var headDown = 0.0
        for s in some {
            upright += first.sure[s]
            let at = (63 - s) * TileModel.classes
            headDown += Double(p[at..<at + TileModel.classes].max() ?? 0)
        }
        return headDown > upright ? (name(model.classify(turned)), over) : (first, quad)
    }

    private static func toRead(_ named: Named, _ quad: Quad, found: Bool) -> BoardRead {
        let fromBlack = drawnFromBlack(named.labels)
        let labels = fromBlack ? named.labels.reversed() : named.labels
        let sureness = fromBlack ? named.sure.reversed() : named.sure
        let oneKing = kings.allSatisfy { king in labels.filter { $0 == king }.count == 1 }
        return BoardRead(
            found: found, corners: quad.points, placement: placement(labels),
            fromBlack: fromBlack, sure: sureness,
            reliable: found && oneKing && sureness.allSatisfy { $0 >= sure })
    }

    // White's pawns stand lower than Black's in a diagram drawn from White's side.
    private static func drawnFromBlack(_ labels: [Int]) -> Bool {
        func row(_ pawn: Int) -> Double? {
            let rows = (0..<64).filter { labels[$0] == pawn }.map { $0 / 8 }
            return rows.isEmpty ? nil : Double(rows.reduce(0, +)) / Double(rows.count)
        }
        guard let white = row(pawns.white), let black = row(pawns.black) else { return false }
        return white < black
    }

    private static func placement(_ labels: [Int]) -> String {
        (0..<8).map { r in
            var row = ""
            var empty = 0
            for c in labels[r * 8..<r * 8 + 8] {
                if c == 0 {
                    empty += 1
                    continue
                }
                if empty > 0 { row += "\(empty)" }
                empty = 0
                row.append(TileModel.labels[c])
            }
            return empty > 0 ? row + "\(empty)" : row
        }.joined(separator: "/")
    }
}
